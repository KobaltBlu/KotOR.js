import { Box3, Matrix4, Vector3 } from "@math";
import { GPUCamera, Mesh, Texture, TextureUsage, type MaterialTexture, type Node, type Renderer } from "@gpu";
import probeBlitSource from "@engine/render/gpu/shaders/odysseyProbeBlit.wgsl";

/** Probe cube face size in pixels: low, and blurred, as the surfaces it shows on are not mirrors. */
export const PROBE_SIZE = 128;
/** Height above the room floor the probe is captured from, at most half the room height. */
export const PROBE_EYE_HEIGHT = 1.6;
/** Material params (MaterialData params5-7: box min, box max, capture point and on) the probe writes. */
const PARAM_MIN = 19;
const PARAM_MAX = 23;
const PARAM_ORIGIN = 27;

/**
 * The six cube faces in WebGPU layer order (+X, -X, +Y, -Y, +Z, -Z): the
 * direction the capture camera looks and its up vector. Rendered with a
 * standard camera, each face comes out mirrored left to right against what
 * the cube lookup expects; the blit into the cube flips it back.
 */
export const PROBE_FACES: readonly { forward: readonly [number, number, number]; up: readonly [number, number, number] }[] = [
  { forward: [1, 0, 0], up: [0, 1, 0] },
  { forward: [-1, 0, 0], up: [0, 1, 0] },
  { forward: [0, 1, 0], up: [0, 0, -1] },
  { forward: [0, -1, 0], up: [0, 0, 1] },
  { forward: [0, 0, 1], up: [0, 1, 0] },
  { forward: [0, 0, -1], up: [0, 1, 0] },
];

/** The world matrix of the camera capturing `face` from `origin`. */
export function probeFaceMatrix(origin: Vector3, face: number, out = new Matrix4()): Matrix4 {
  const { forward, up } = PROBE_FACES[face];
  const target = new Vector3(origin.x + forward[0], origin.y + forward[1], origin.z + forward[2]);
  out.lookAt(origin, target, new Vector3(up[0], up[1], up[2]));
  out.setPosition(origin);
  return out;
}

/**
 * Where a room's probe is captured: at eye height above the walkable floor
 * point nearest the middle of its box (the box bottom may be a pit or the
 * underside of the floor), or above the box bottom when it has no floor.
 */
export function probeOrigin(box: Box3, floor: readonly Vector3[] = [], out = new Vector3()): Vector3 {
  const cx = 0.5 * (box.min.x + box.max.x), cy = 0.5 * (box.min.y + box.max.y);
  let best: Vector3 | null = null, bestDistance = Infinity;
  for (const point of floor) {
    // A walkmesh that does not line up with the room's geometry is ignored.
    if (!box.containsPoint(point)) continue;
    const distance = (point.x - cx) ** 2 + (point.y - cy) ** 2;
    if (distance < bestDistance) { best = point; bestDistance = distance; }
  }
  const ground = best ? best.z : box.min.z;
  const room = Math.max(0, box.max.z - ground);
  if (best) out.set(best.x, best.y, ground + Math.min(PROBE_EYE_HEIGHT, room * 0.5));
  else out.set(cx, cy, ground + Math.min(PROBE_EYE_HEIGHT, room * 0.5));
  return out;
}

interface ReflectiveMaterial {
  material: Mesh['material'];
  original: MaterialTexture;
}

interface RoomProbe {
  name: string;
  box: Box3;
  origin: Vector3;
  groups: Set<string>;
  cube: Texture;
  materials: ReflectiveMaterial[];
  captured: boolean;
  applied: boolean;
}

const CUBE_SAMPLER: GPUSamplerDescriptor = { magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge', addressModeW: 'clamp-to-edge' };

/**
 * Room reflection probes (Enhanced Graphics): each room with reflective
 * surfaces gets a cube map of itself and the rooms it sees, captured once
 * from the middle of the room, which its surfaces reflect, box-projected to
 * the room's bounds, in place of their envmap. Screen-space reflections,
 * when on, draw over them where the screen has what is reflected.
 */
export class GpuReflectionProbes {
  enabled = false;
  private readonly probes = new Map<string, RoomProbe>();
  private readonly camera = new GPUCamera(90, 1, 0.05, 1000, true);
  private readonly matrix = new Matrix4();
  private face: Texture | null = null;
  private pipeline: GPURenderPipeline | null = null;
  private readonly sampler: GPUSampler;
  private readonly module: GPUShaderModule;

  constructor(private readonly device: GPUDevice) {
    this.module = device.createShaderModule({ label: 'probe-blit', code: probeBlitSource });
    this.sampler = device.createSampler({ label: 'probe-blit', magFilter: 'linear', minFilter: 'linear' });
  }

  /**
   * Track a built room. `linked` are the rooms its VIS says it sees;
   * `floor` its walkable face centres in world space.
   */
  addRoom(name: string, group: Node, linked: readonly string[], floor: readonly Vector3[] = []): void {
    if (this.probes.has(name)) return;
    const materials: ReflectiveMaterial[] = [];
    const box = new Box3();
    const meshBox = new Box3();
    group.updateMatrixWorld(true);
    group.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      const geometry = node.geometry;
      if (geometry.hasAttribute('position')) box.union(meshBox.copy(geometry.boundingBox ?? geometry.computeBoundingBox()).applyMatrix4(node.matrixWorld));
      const material = node.material;
      const env = material.textures.get('envMap');
      if (env && material.defines.USE_ENVMAP && !material.defines.USE_WATER && !materials.some((m) => m.material === material)) {
        materials.push({ material, original: env });
      }
    });
    // A new room may show up in the others' captures.
    this.invalidate();
    if (!materials.length || box.isEmpty()) return;
    this.probes.set(name, {
      name, box, origin: probeOrigin(box, floor), groups: new Set([name, ...linked]),
      cube: new Texture(this.device, {
        label: `probe ${name}`, size: [PROBE_SIZE, PROBE_SIZE, 6], format: 'rgba16float',
        usage: TextureUsage.TEXTURE_BINDING | TextureUsage.RENDER_ATTACHMENT | TextureUsage.COPY_SRC,
      }),
      materials, captured: false, applied: false,
    });
  }

  /** Forget every room (area change). Their materials go with them. */
  clear(): void {
    for (const probe of this.probes.values()) probe.cube.dispose();
    this.probes.clear();
  }

  /** Probes are re-captured, one a frame (lighting or rooms changed). */
  invalidate(): void {
    for (const probe of this.probes.values()) probe.captured = false;
  }

  get count(): number { return this.probes.size; }
  get capturedCount(): number { let n = 0; for (const p of this.probes.values()) if (p.captured) n++; return n; }

  /**
   * After the frame: capture one probe that has none yet (once every room
   * is built, `ready`), and swap the room materials to their probes (or
   * back to their envmaps when off).
   */
  update(renderer: Renderer, ready: boolean): void {
    if (this.enabled && ready) {
      for (const probe of this.probes.values()) {
        if (probe.captured) continue;
        this.capture(renderer, probe);
        break;
      }
    }
    for (const probe of this.probes.values()) {
      const want = this.enabled && probe.captured;
      if (want !== probe.applied) this.apply(probe, want);
    }
  }

  dispose(): void {
    this.clear();
    this.face?.dispose();
  }

  private capture(renderer: Renderer, probe: RoomProbe): void {
    const face = this.face ??= new Texture(this.device, {
      label: 'probe-face', size: [PROBE_SIZE, PROBE_SIZE], format: renderer.sceneFormat,
      usage: TextureUsage.RENDER_ATTACHMENT | TextureUsage.TEXTURE_BINDING,
    });
    const pipeline = this.pipeline ??= this.device.createRenderPipeline({
      label: 'probe-blit',
      layout: 'auto',
      vertex: { module: this.module, entryPoint: 'vs_main' },
      fragment: { module: this.module, entryPoint: 'fs_main', targets: [{ format: 'rgba16float' }] },
      primitive: { topology: 'triangle-list' },
    });
    const group = this.device.createBindGroup({
      label: 'probe-blit',
      layout: pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: face.createView() }, { binding: 1, resource: this.sampler }],
    });
    for (let i = 0; i < 6; i++) {
      this.camera.setWorldMatrix(probeFaceMatrix(probe.origin, i, this.matrix));
      renderer.renderStatic(this.camera, face, probe.groups);
      const encoder = this.device.createCommandEncoder({ label: 'probe-blit' });
      const pass = encoder.beginRenderPass({
        label: 'probe-blit',
        colorAttachments: [{ view: probe.cube.createView({ dimension: '2d', baseArrayLayer: i, arrayLayerCount: 1 }), loadOp: 'clear', clearValue: { r: 0, g: 0, b: 0, a: 1 }, storeOp: 'store' }],
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.draw(3);
      pass.end();
      this.device.queue.submit([encoder.finish()]);
    }
    probe.captured = true;
  }

  private apply(probe: RoomProbe, on: boolean): void {
    probe.applied = on;
    const { min, max } = probe.box;
    for (const { material, original } of probe.materials) {
      const params = material.params;
      if (on) {
        material.setTexture('envMap', { texture: probe.cube, dimension: 'cube', sampler: CUBE_SAMPLER });
        const origin = probe.origin;
        params[PARAM_MIN] = min.x; params[PARAM_MIN + 1] = min.y; params[PARAM_MIN + 2] = min.z;
        params[PARAM_MAX] = max.x; params[PARAM_MAX + 1] = max.y; params[PARAM_MAX + 2] = max.z;
        params[PARAM_ORIGIN] = origin.x; params[PARAM_ORIGIN + 1] = origin.y; params[PARAM_ORIGIN + 2] = origin.z; params[PARAM_ORIGIN + 3] = 1;
      } else {
        material.setTexture('envMap', original);
        params[PARAM_ORIGIN + 3] = 0;
      }
      material.markDataChanged();
    }
  }
}
