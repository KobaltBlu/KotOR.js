import { Box3, Matrix4, Vector3 } from "@math";
import { BufferUsage, GPUCamera, Mesh, MipmapGenerator, Texture, TextureUsage, fullMipCount, type Geometry, type MaterialTexture, type Node, type Renderer } from "@gpu";
import probeBlitSource from "@engine/render/gpu/shaders/odysseyProbeBlit.wgsl";
import probeMeasureSource from "@engine/render/gpu/shaders/odysseyProbeMeasure.wgsl";

/** Probe cube face size in pixels: low, and blurred, as the surfaces it shows on are not mirrors. */
export const PROBE_SIZE = 128;
/** Mip levels of a probe cube, down to 1x1: rough surfaces read the blurrier ones. */
export const PROBE_MIPS = fullMipCount(PROBE_SIZE, PROBE_SIZE);
/** Height above the room floor the probe is captured from, at most half the room height. */
export const PROBE_EYE_HEIGHT = 1.6;
/**
 * The most a probe is brightened to match the envmap it stands in for. A
 * capture darker than that (an unlit corner) is not a reflection worth
 * showing: the surface keeps its envmap.
 */
export const PROBE_MAX_GAIN = 8;
/** Below this mean luminance a capture counts as black. */
const PROBE_BLACK = 1e-3;
/**
 * Mip bias for bump-mapped surfaces (sand, paving, rock): their bumps break
 * the reflection up, so they show a soft sheen of the room, not a mirror of it.
 */
export const PROBE_BUMP_BIAS = 2;
/**
 * How alike a material's faces must point (|area-weighted mean normal|, 1 =
 * all one way) for its brightness to be matched over the hemisphere they face
 * (floors: what is above them) rather than the whole sphere.
 */
export const PROBE_FACING_COHERENCE = 0.5;
/**
 * Material params (MaterialData params5-7: box min, gain, box max, mip bias,
 * capture point and on) the probe writes.
 */
const PARAM_MIN = 19;
const PARAM_GAIN = 22;
const PARAM_MAX = 23;
const PARAM_BIAS = 26;
const PARAM_ORIGIN = 27;

/**
 * The probe's brightness scale for a surface: what its envmap shows over
 * what the probe shows (mean luminance, each as the surface sees it), so a
 * probe adds as much light as the envmap the artist chose for the surface,
 * and only the room it shows is new. Null when the probe is too dark to be
 * brought up to the envmap: the surface keeps its envmap.
 */
export function probeGain(envmap: number, probe: number): number | null {
  if (!Number.isFinite(envmap) || !Number.isFinite(probe)) return null;
  if (probe < PROBE_BLACK) return envmap < PROBE_BLACK ? 1 : null;
  const gain = Math.max(0, envmap) / probe;
  return gain > PROBE_MAX_GAIN ? null : gain;
}

/** The scene lighting a probe capture is drawn with. */
export interface ProbeLighting {
  clearColor: { r: number; g: number; b: number };
  fog: { enabled: boolean; color: { r: number; g: number; b: number }; near: number; far: number };
  ambientColor: { r: number; g: number; b: number };
  sun: { enabled: boolean; color: { r: number; g: number; b: number }; direction: { x: number; y: number; z: number } };
}

/**
 * Whether `lighting` differs from what `last` holds, updating `last`. An
 * open-air probe shows the clear colour for its sky and the fog for its
 * distance, and the area sets those (and its sun) after its rooms are
 * built, again at day and night, and when a script changes the fog.
 */
export function probeLightingChanged(lighting: ProbeLighting, last: number[]): boolean {
  const { clearColor: c, fog, ambientColor: a, sun } = lighting;
  let changed = last.length === 0;
  let i = 0;
  const put = (value: number): void => {
    if (!Object.is(last[i], value)) { last[i] = value; changed = true; }
    i++;
  };
  put(c.r); put(c.g); put(c.b);
  put(fog.enabled ? 1 : 0); put(fog.color.r); put(fog.color.g); put(fog.color.b); put(fog.near); put(fog.far);
  put(a.r); put(a.g); put(a.b);
  put(sun.enabled ? 1 : 0); put(sun.color.r); put(sun.color.g); put(sun.color.b);
  put(sun.direction.x); put(sun.direction.y); put(sun.direction.z);
  return changed;
}

/** Which way a material's faces point, as far as they agree. */
export interface SurfaceFacing {
  /** Area-weighted sum of the face normals (world space). */
  normal: Vector3;
  /** Total face area. */
  area: number;
}

const _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _n = new Vector3(), _m = new Vector3();

/** Component `i` of a float attribute, interleaved or not, into `out`. */
function readVec3(array: Float32Array, stride: number, offset: number, i: number, out: Vector3): Vector3 {
  const at = i * stride + offset;
  return out.set(array[at], array[at + 1], array[at + 2]);
}

/**
 * Add a mesh's faces to `facing`: each triangle's mean vertex normal, by its
 * area, in world space (rotation of `matrixWorld` only). Meshes without
 * float positions and normals add nothing.
 */
export function addSurfaceFacing(geometry: Geometry, matrixWorld: Matrix4, facing: SurfaceFacing): void {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  if (!position || !normal || !(position.array instanceof Float32Array) || !(normal.array instanceof Float32Array)) return;
  const pStride = position.stride ? position.stride / 4 : position.itemSize, pOffset = (position.offset ?? 0) / 4;
  const nStride = normal.stride ? normal.stride / 4 : normal.itemSize, nOffset = (normal.offset ?? 0) / 4;
  const index = geometry.index;
  const count = geometry.drawableCount;
  const sum = _m.set(0, 0, 0);
  let area = 0;
  for (let t = 0; t + 2 < count; t += 3) {
    const i0 = index ? index[t] : t, i1 = index ? index[t + 1] : t + 1, i2 = index ? index[t + 2] : t + 2;
    readVec3(position.array, pStride, pOffset, i0, _a);
    readVec3(position.array, pStride, pOffset, i1, _b).sub(_a);
    readVec3(position.array, pStride, pOffset, i2, _c).sub(_a);
    const twice = _b.cross(_c).length();
    if (!(twice > 0)) continue;
    readVec3(normal.array, nStride, nOffset, i0, _n);
    _n.add(readVec3(normal.array, nStride, nOffset, i1, _a));
    _n.add(readVec3(normal.array, nStride, nOffset, i2, _a));
    const length = _n.length();
    if (!(length > 0)) continue;
    sum.addScaledVector(_n, twice * 0.5 / length);
    area += twice * 0.5;
  }
  if (!(area > 0)) return;
  const strength = sum.length();
  if (strength > 0) facing.normal.addScaledVector(sum.transformDirection(matrixWorld), strength);
  facing.area += area;
}

/**
 * The hemisphere (xyz, w = 1) a material's reflections mostly come from, or
 * w = 0 for the whole sphere when its faces point every which way.
 */
export function facingHemisphere(facing: SurfaceFacing): [number, number, number, number] {
  const strength = facing.normal.length();
  if (!(facing.area > 0) || strength / facing.area < PROBE_FACING_COHERENCE) return [0, 0, 1, 0];
  return [facing.normal.x / strength, facing.normal.y / strength, facing.normal.z / strength, 1];
}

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

/** A reflective material's measurement, for debugging. */
export interface ProbeGainReport {
  room: string;
  envmap: string;
  gain: number | null;
  envmapMean: number;
  probeMean: number;
  hemisphere: [number, number, number, number];
}

interface ReflectiveMaterial {
  material: Mesh['material'];
  original: MaterialTexture;
  /** Which way the material's faces in this room point. */
  facing: SurfaceFacing;
  /** Brightness scale from the last measurement; null keeps the envmap. */
  gain: number | null;
  /** Mean luminance of the envmap and of the probe, as last measured. */
  envmapMean: number;
  probeMean: number;
}

interface RoomProbe {
  name: string;
  box: Box3;
  origin: Vector3;
  /** The room's walkable face centres in world space, as they are now. */
  floor: () => readonly Vector3[];
  /** The rooms its VIS says it sees, as they are now. */
  linked: () => readonly string[];
  /** The rooms the last capture drew: itself and those it sees. */
  groups: Set<string>;
  cube: Texture;
  materials: ReflectiveMaterial[];
  captured: boolean;
  /** The capture's brightness has been measured against each envmap. */
  measured: boolean;
  /**
   * Some capture has been measured: its gains stay applied while the probe
   * is captured again, rather than flashing back to the envmaps.
   */
  hasGains: boolean;
  /** Bumped on each new capture, so a late measurement of an older one is dropped. */
  serial: number;
  applied: boolean;
}

const CUBE_SAMPLER: GPUSamplerDescriptor = { magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge', addressModeW: 'clamp-to-edge' };

/**
 * Room reflection probes (Enhanced Graphics): each room with reflective
 * surfaces gets a cube map of itself and the rooms it sees, captured once
 * from the middle of the room, which its surfaces reflect, box-projected to
 * the room's bounds, in place of their envmap. Screen-space reflections,
 * when on, draw over them where the screen has what is reflected.
 *
 * The envmap an artist gave a surface set how much light its reflection
 * adds (sand and paving have broad masks and dim, muted cubes), so each
 * probe is scaled per surface to the brightness of the envmap it replaces,
 * measured over the directions the surface faces: the room shows, at the
 * envmap's strength. Open-topped exterior rooms would otherwise add the sky
 * to the ground at full strength.
 */
export class GpuReflectionProbes {
  enabled = false;
  private readonly probes = new Map<string, RoomProbe>();
  private readonly camera = new GPUCamera(90, 1, 0.05, 1000, true);
  private readonly matrix = new Matrix4();
  private face: Texture | null = null;
  private pipeline: GPURenderPipeline | null = null;
  private measurePipeline: GPUComputePipeline | null = null;
  private readonly sampler: GPUSampler;
  private readonly measureSampler: GPUSampler;
  private readonly module: GPUShaderModule;
  private readonly measureModule: GPUShaderModule;
  private readonly mipmaps: MipmapGenerator;

  constructor(private readonly device: GPUDevice) {
    this.module = device.createShaderModule({ label: 'probe-blit', code: probeBlitSource });
    this.measureModule = device.createShaderModule({ label: 'probe-measure', code: probeMeasureSource });
    this.sampler = device.createSampler({ label: 'probe-blit', magFilter: 'linear', minFilter: 'linear' });
    this.measureSampler = device.createSampler({ label: 'probe-measure', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
    this.mipmaps = new MipmapGenerator(device);
  }

  /**
   * Track a built room. `linked` gives the rooms its VIS says it sees and
   * `floor` its walkable face centres in world space. Both are asked at each
   * capture: a room's walkmesh and links can arrive after its model is built.
   */
  addRoom(name: string, group: Node, linked: () => readonly string[] = () => [], floor: () => readonly Vector3[] = () => []): void {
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
      if (!env || !material.defines.USE_ENVMAP || material.defines.USE_ENVMAP_SPHERE || material.defines.USE_WATER) return;
      let entry = materials.find((m) => m.material === material);
      if (!entry) materials.push(entry = { material, original: env, facing: { normal: new Vector3(), area: 0 }, gain: null, envmapMean: 0, probeMean: 0 });
      addSurfaceFacing(geometry, node.matrixWorld, entry.facing);
    });
    // A new room may show up in the others' captures.
    this.invalidate();
    if (!materials.length || box.isEmpty()) return;
    this.probes.set(name, {
      name, box, origin: probeOrigin(box, floor()), floor, linked, groups: new Set([name]),
      cube: new Texture(this.device, {
        label: `probe ${name}`, size: [PROBE_SIZE, PROBE_SIZE, 6], format: 'rgba16float', mipLevelCount: PROBE_MIPS,
        usage: TextureUsage.TEXTURE_BINDING | TextureUsage.RENDER_ATTACHMENT | TextureUsage.COPY_SRC,
      }),
      materials, captured: false, measured: false, hasGains: false, serial: 0, applied: false,
    });
  }

  /** Forget every room (area change). Their materials go with them. */
  clear(): void {
    for (const probe of this.probes.values()) probe.cube.dispose();
    this.probes.clear();
  }

  /** Probes are re-captured, one a frame (lighting or rooms changed). */
  invalidate(): void {
    for (const probe of this.probes.values()) { probe.captured = false; probe.measured = false; }
  }

  get count(): number { return this.probes.size; }
  /** A probe still to capture the scene as it stands (it may capture this frame). */
  get capturing(): boolean {
    if (!this.enabled) return false;
    for (const p of this.probes.values()) if (!p.captured) return true;
    return false;
  }
  get capturedCount(): number { let n = 0; for (const p of this.probes.values()) if (p.captured && p.measured) n++; return n; }

  /**
   * A room's capture once taken (null while probes are off or it has none):
   * the scene from a fixed point, which glass in the room matches its
   * reflection's brightness to. The serial changes with each new capture.
   */
  roomCapture(room: string): { cube: Texture; serial: number } | null {
    if (!this.enabled) return null;
    const probe = this.probes.get(room);
    return probe?.captured ? { cube: probe.cube, serial: probe.serial } : null;
  }

  /** Each room's reflective materials and the brightness scale they took (debugging). */
  get gains(): ProbeGainReport[] {
    const out: ProbeGainReport[] = [];
    for (const probe of this.probes.values()) {
      for (const m of probe.materials) {
        out.push({
          room: probe.name, envmap: m.original.texture.descriptor.label ?? '', gain: m.gain,
          envmapMean: m.envmapMean, probeMean: m.probeMean, hemisphere: facingHemisphere(m.facing),
        });
      }
    }
    return out;
  }

  /**
   * After the frame: capture one probe that has none yet (once every room
   * is built, `ready`), and swap the room materials to their probes once
   * measured (or back to their envmaps when off).
   */
  update(renderer: Renderer, ready: boolean): void {
    if (this.enabled && ready) {
      for (const probe of this.probes.values()) {
        if (probe.captured) continue;
        this.capture(renderer, probe);
        this.measure(probe);
        break;
      }
    }
    for (const probe of this.probes.values()) {
      const want = this.enabled && probe.hasGains;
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
    // Stand on the floor as it is now: below it, the surfaces would reflect
    // the room as seen from underneath.
    probeOrigin(probe.box, probe.floor(), probe.origin);
    probe.groups.clear();
    probe.groups.add(probe.name);
    for (const room of probe.linked()) probe.groups.add(room);
    for (let i = 0; i < 6; i++) {
      this.camera.setWorldMatrix(probeFaceMatrix(probe.origin, i, this.matrix));
      // Linear fog: the volumetric fog volume is the main camera's.
      renderer.renderStatic(this.camera, face, probe.groups, false, false);
      const encoder = this.device.createCommandEncoder({ label: 'probe-blit' });
      const pass = encoder.beginRenderPass({
        label: 'probe-blit',
        colorAttachments: [{ view: probe.cube.createView({ dimension: '2d', baseMipLevel: 0, mipLevelCount: 1, baseArrayLayer: i, arrayLayerCount: 1 }), loadOp: 'clear', clearValue: { r: 0, g: 0, b: 0, a: 1 }, storeOp: 'store' }],
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.draw(3);
      pass.end();
      this.device.queue.submit([encoder.finish()]);
    }
    this.mipmaps.generate(probe.cube);
    probe.captured = true;
    probe.measured = false;
    probe.serial++;
  }

  /**
   * Measure the new capture against each material's envmap, over the
   * directions the material faces, and set the gains once the GPU answers.
   */
  private measure(probe: RoomProbe): void {
    const pipeline = this.measurePipeline ??= this.device.createComputePipeline({
      label: 'probe-measure',
      layout: 'auto',
      compute: { module: this.measureModule, entryPoint: 'main' },
    });
    const jobs = probe.materials.length * 2;
    const bytes = jobs * 8;
    const results = this.device.createBuffer({ label: 'probe-measure', size: bytes, usage: BufferUsage.STORAGE | BufferUsage.COPY_SRC });
    const readback = this.device.createBuffer({ label: 'probe-measure-read', size: bytes, usage: BufferUsage.MAP_READ | BufferUsage.COPY_DST });
    const uniforms: GPUBuffer[] = [];
    const encoder = this.device.createCommandEncoder({ label: 'probe-measure' });
    const pass = encoder.beginComputePass({ label: 'probe-measure' });
    pass.setPipeline(pipeline);
    probe.materials.forEach((m, k) => {
      const hemisphere = facingHemisphere(m.facing);
      const cubes = [m.original.texture, probe.cube];
      cubes.forEach((cube, j) => {
        const slot = k * 2 + j;
        const uniform = this.device.createBuffer({ label: 'probe-measure-job', size: 32, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
        const data = new ArrayBuffer(32);
        new Float32Array(data, 0, 4).set(hemisphere);
        new Uint32Array(data, 16, 4).set([slot, 0, 0, 0]);
        this.device.queue.writeBuffer(uniform, 0, data);
        uniforms.push(uniform);
        pass.setBindGroup(0, this.device.createBindGroup({
          label: 'probe-measure',
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: cube.createView({ dimension: 'cube' }) },
            { binding: 1, resource: this.measureSampler },
            { binding: 2, resource: { buffer: uniform } },
            { binding: 3, resource: { buffer: results } },
          ],
        }));
        pass.dispatchWorkgroups(1);
      });
    });
    pass.end();
    encoder.copyBufferToBuffer(results, 0, readback, 0, bytes);
    this.device.queue.submit([encoder.finish()]);
    const serial = probe.serial;
    const done = (): void => { results.destroy(); for (const u of uniforms) u.destroy(); };
    readback.mapAsync(GPUMapMode.READ).then(() => {
      const sums = new Float32Array(readback.getMappedRange().slice(0));
      readback.unmap();
      readback.destroy();
      done();
      // A newer capture, or another area, took its place meanwhile.
      if (this.probes.get(probe.name) !== probe || probe.serial !== serial || !probe.captured) return;
      probe.materials.forEach((m, k) => {
        const mean = (at: number): number => sums[at + 1] > 0 ? sums[at] / sums[at + 1] : 0;
        m.envmapMean = mean(k * 4);
        m.probeMean = mean(k * 4 + 2);
        m.gain = probeGain(m.envmapMean, m.probeMean);
      });
      probe.measured = true;
      probe.hasGains = true;
      // Apply the new gains (and drop the envmap where one no longer matches).
      probe.applied = false;
    }, () => { readback.destroy(); done(); });
  }

  private apply(probe: RoomProbe, on: boolean): void {
    probe.applied = on;
    const { min, max } = probe.box;
    for (const { material, original, gain } of probe.materials) {
      const params = material.params;
      if (on && gain !== null) {
        material.setTexture('envMap', { texture: probe.cube, dimension: 'cube', sampler: CUBE_SAMPLER });
        const origin = probe.origin;
        params[PARAM_MIN] = min.x; params[PARAM_MIN + 1] = min.y; params[PARAM_MIN + 2] = min.z;
        params[PARAM_GAIN] = gain;
        params[PARAM_MAX] = max.x; params[PARAM_MAX + 1] = max.y; params[PARAM_MAX + 2] = max.z;
        params[PARAM_BIAS] = material.defines.USE_BUMPMAP || material.defines.USE_NORMALMAP ? PROBE_BUMP_BIAS : 0;
        params[PARAM_ORIGIN] = origin.x; params[PARAM_ORIGIN + 1] = origin.y; params[PARAM_ORIGIN + 2] = origin.z; params[PARAM_ORIGIN + 3] = 1;
      } else {
        material.setTexture('envMap', original);
        params[PARAM_GAIN] = 0;
        params[PARAM_BIAS] = 0;
        params[PARAM_ORIGIN + 3] = 0;
      }
      material.markDataChanged();
    }
  }
}
