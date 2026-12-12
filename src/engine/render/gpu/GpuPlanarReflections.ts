import { Box3, Matrix4, Vector3 } from "@math";
import { GPUCamera, Mesh, Texture, TextureUsage, type Node, type ReflectionUndersides, type Renderer } from "@gpu";

/** The reflection renders at this share of the screen size. */
export const PLANAR_REFLECTION_SCALE = 0.5;
/** How far below the water the clip plane sits, so the shore meets its reflection. */
export const PLANAR_CLIP_OFFSET = 0.05;
/** Vertex heights within this of each other count as one water level. */
const LEVEL_STEP = 0.05;
/** The share of a water mesh's vertices that must lie on its level. */
const LEVEL_SHARE = 0.3;
/** How far a gently sloped water mesh's vertices may stray from its fitted plane. */
const PLANE_FIT_TOLERANCE = 0.25;
/** Water planes this close (offset, and normal angle) share one reflection. */
const SAME_PLANE = 0.25;
const SAME_NORMAL = 0.999;
/** Material params (MaterialData params5: plane normal xyz, constant w) the water reads. */
const PARAM_PLANE = 19;
/** Oblique depth scale: keeps everything above the water inside [0, 1] depth. */
const OBLIQUE_SCALE = 0.5;
/** At most this many water planes reflect at once (each is a scene pass). */
export const MAX_WATER_PLANES = 3;

const REFLECTION_SAMPLER: GPUSamplerDescriptor = { magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' };

/** A plane n · p + constant = 0 with a unit normal, facing up (the side reflections are seen from). */
export interface WaterPlane {
  normal: Vector3;
  constant: number;
}

export function horizontalPlane(height: number): WaterPlane {
  return { normal: new Vector3(0, 0, 1), constant: -height };
}

/**
 * The height most of the points share (a river and its banks can be one
 * mesh), or null when no height has at least LEVEL_SHARE of them.
 */
export function waterLevel(heights: readonly number[]): number | null {
  if (!heights.length) return null;
  const counts = new Map<number, { count: number; sum: number }>();
  for (const z of heights) {
    const key = Math.round(z / LEVEL_STEP);
    const bucket = counts.get(key) ?? { count: 0, sum: 0 };
    bucket.count++; bucket.sum += z;
    counts.set(key, bucket);
  }
  let best: { count: number; height: number } | null = null;
  for (const [key, bucket] of counts) {
    // Neighbouring buckets are the same level split by rounding.
    const merged = bucket.count + (counts.get(key - 1)?.count ?? 0) + (counts.get(key + 1)?.count ?? 0);
    if (!best || merged > best.count) best = { count: merged, height: bucket.sum / bucket.count };
  }
  return best && best.count >= heights.length * LEVEL_SHARE ? best.height : null;
}

/**
 * The plane water lies in: its level when most of it is level, otherwise
 * the least-squares plane z = ax + by + c when every point lies within
 * PLANE_FIT_TOLERANCE of it (gently sloped rivers), otherwise null.
 */
export function waterPlane(points: readonly Vector3[]): WaterPlane | null {
  const level = waterLevel(points.map((p) => p.z));
  if (level !== null) return horizontalPlane(level);
  if (points.length < 3) return null;
  let sx = 0, sy = 0, sz = 0, sxx = 0, sxy = 0, syy = 0, sxz = 0, syz = 0;
  const n = points.length;
  for (const p of points) {
    sx += p.x; sy += p.y; sz += p.z;
    sxx += p.x * p.x; sxy += p.x * p.y; syy += p.y * p.y;
    sxz += p.x * p.z; syz += p.y * p.z;
  }
  // Normal equations, centred.
  const mx = sx / n, my = sy / n, mz = sz / n;
  const cxx = sxx / n - mx * mx, cxy = sxy / n - mx * my, cyy = syy / n - my * my;
  const cxz = sxz / n - mx * mz, cyz = syz / n - my * mz;
  const det = cxx * cyy - cxy * cxy;
  if (Math.abs(det) < 1e-9) return null;
  const a = (cxz * cyy - cyz * cxy) / det;
  const b = (cyz * cxx - cxz * cxy) / det;
  const c = mz - a * mx - b * my;
  for (const p of points) if (Math.abs(a * p.x + b * p.y + c - p.z) > PLANE_FIT_TOLERANCE) return null;
  // z = ax + by + c  ->  -a x - b y + z - c = 0
  const normal = new Vector3(-a, -b, 1);
  const length = normal.length();
  normal.divideScalar(length);
  return { normal, constant: -c / length };
}

function samePlane(a: WaterPlane, b: WaterPlane): boolean {
  return a.normal.dot(b.normal) > SAME_NORMAL && Math.abs(a.constant - b.constant) < SAME_PLANE;
}

/** Reflect a point in a plane. */
export function mirrorPoint(point: Vector3, plane: WaterPlane, out = new Vector3()): Vector3 {
  const distance = plane.normal.dot(point) + plane.constant;
  return out.copy(point).addScaledVector(plane.normal, -2 * distance);
}

function mirrorDirection(direction: Vector3, plane: WaterPlane): Vector3 {
  return direction.addScaledVector(plane.normal, -2 * plane.normal.dot(direction));
}

/**
 * The world matrix of the camera that sees the reflection of `matrixWorld`'s
 * view in `plane`: its eye, forward and up mirrored. It is a standard camera
 * (not a mirrored one, which would turn every triangle's winding around), so
 * what it sees is the reflection flipped left to right.
 */
export function mirroredCameraMatrix(matrixWorld: Matrix4, plane: WaterPlane, out = new Matrix4()): Matrix4 {
  const e = matrixWorld.elements;
  const eye = mirrorPoint(new Vector3(e[12], e[13], e[14]), plane);
  const forward = mirrorDirection(new Vector3(-e[8], -e[9], -e[10]), plane);
  const up = mirrorDirection(new Vector3(e[4], e[5], e[6]), plane);
  out.lookAt(eye, eye.clone().add(forward), up);
  out.setPosition(eye);
  return out;
}

/**
 * Replace a reversed-Z projection's near plane with `viewPlane` (a view-space
 * plane, normal toward what stays): nothing on its far side draws, so what
 * is under the water stays out of its reflection.
 */
export function obliqueProjection(projection: Matrix4, viewPlane: readonly [number, number, number, number], out = new Matrix4()): Matrix4 {
  out.copy(projection);
  const e = out.elements;
  const [a, b, c, d] = viewPlane;
  const length = Math.hypot(a, b, c) || 1;
  const k = OBLIQUE_SCALE / length;
  // Depth row = w row - k * plane: depth 1 (near) on the plane, falling away from it.
  e[2] = e[3] - k * a;
  e[6] = e[7] - k * b;
  e[10] = e[11] - k * c;
  e[14] = e[15] - k * d;
  return out;
}

/** `plane` in the view space of a camera with world matrix `matrixWorld`. */
export function viewSpacePlane(matrixWorld: Matrix4, plane: WaterPlane): [number, number, number, number] {
  const e = matrixWorld.elements;
  const world = [plane.normal.x, plane.normal.y, plane.normal.z, plane.constant];
  const out: [number, number, number, number] = [0, 0, 0, 0];
  for (let i = 0; i < 4; i++) out[i] = e[4 * i] * world[0] + e[4 * i + 1] * world[1] + e[4 * i + 2] * world[2] + e[4 * i + 3] * world[3];
  return out;
}

interface WaterSurface {
  room: string;
  material: Mesh['material'];
  box: Box3;
  plane: WaterPlane;
}

/**
 * The planes of the water the camera can see (in a visible room, inside its
 * view, and with the eye above it), nearest first, one per plane and at most
 * `max`. Water behind the camera (a pool at its back) takes no reflection.
 */
export function pickWaterPlanes(surfaces: readonly Pick<WaterSurface, 'room' | 'box' | 'plane'>[], camera: GPUCamera, visible?: ReadonlySet<string | number>, max = MAX_WATER_PLANES): WaterPlane[] {
  const seen: { plane: WaterPlane; distance: number }[] = [];
  const eye = camera.position;
  for (const surface of surfaces) {
    if (visible && !visible.has(surface.room)) continue;
    if (surface.plane.normal.dot(eye) + surface.plane.constant <= 0) continue;
    if (!camera.frustum.intersectsBox(surface.box)) continue;
    const distance = surface.box.distanceToPoint(eye);
    const same = seen.find((s) => samePlane(s.plane, surface.plane));
    if (!same) seen.push({ plane: surface.plane, distance });
    else if (distance < same.distance) same.distance = distance;
  }
  return seen.sort((a, b) => a.distance - b.distance).slice(0, max).map((s) => s.plane);
}

/** The plane of the nearest water the camera can see, or null. */
export function pickWaterPlane(surfaces: readonly Pick<WaterSurface, 'room' | 'box' | 'plane'>[], camera: GPUCamera, visible?: ReadonlySet<string | number>): WaterPlane | null {
  return pickWaterPlanes(surfaces, camera, visible, 1)[0] ?? null;
}

/**
 * Planar water reflections (Enhanced Graphics): each frame the scene is
 * drawn from the camera mirrored in each visible water plane (the sea and a
 * pool above it each get their own), and water in that plane reflects it in
 * place of its envmap.
 */
export class GpuPlanarReflections {
  enabled = false;
  /** How the reflection fills the gaps under one-sided level meshes (the Reflection Undersides option). */
  undersides: ReflectionUndersides = 'off';
  private readonly surfaces: WaterSurface[] = [];
  private readonly camera = new GPUCamera(55, 1, 0.1, 1000, true);
  private readonly matrix = new Matrix4();
  private readonly projection = new Matrix4();
  private readonly targets: Texture[] = [];
  private readonly active = new Set<Mesh['material']>();
  /** The water planes reflected last frame, nearest first. */
  planes: WaterPlane[] = [];

  constructor(private readonly device: GPUDevice) {}

  /** Track a built room's water (water with an envmap; the rest has nothing to reflect into). */
  addRoom(name: string, group: Node): void {
    group.updateMatrixWorld(true);
    group.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      const material = node.material;
      if (!material.defines.USE_WATER || !material.defines.USE_ENVMAP) return;
      const geometry = node.geometry;
      if (!geometry.hasAttribute('position')) return;
      const box = (geometry.boundingBox ?? geometry.computeBoundingBox()).clone().applyMatrix4(node.matrixWorld);
      if (box.isEmpty()) return;
      const points: Vector3[] = [];
      geometry.forEachPosition((v) => { points.push(v.clone().applyMatrix4(node.matrixWorld)); });
      const plane = waterPlane(points);
      if (plane) this.surfaces.push({ room: name, material, box, plane });
    });
  }

  clear(): void {
    for (const material of this.active) this.setReflection(material, null, null);
    this.active.clear();
    this.surfaces.length = 0;
    this.planes = [];
  }

  get surfaceCount(): number { return this.surfaces.length; }

  /**
   * Before the frame: pick the visible water nearest `camera`, draw its
   * reflection, and point the water in that plane to it.
   */
  update(renderer: Renderer, camera: GPUCamera, visible: ReadonlySet<string | number> | undefined, width: number, height: number): void {
    const planes = this.enabled ? pickWaterPlanes(this.surfaces, camera, visible) : [];
    this.planes = planes;
    const want = new Map<Mesh['material'], { plane: WaterPlane; target: Texture }>();
    planes.forEach((plane, index) => {
      const materials: Mesh['material'][] = [];
      for (const surface of this.surfaces) {
        if (want.has(surface.material) || !samePlane(surface.plane, plane)) continue;
        if (!visible || visible.has(surface.room)) materials.push(surface.material);
      }
      if (!materials.length) return;
      const target = this.ensureTarget(index, renderer, width, height);
      this.render(renderer, camera, plane, target, visible);
      for (const material of materials) want.set(material, { plane, target });
    });
    for (const material of this.active) if (!want.has(material)) this.setReflection(material, null, null);
    for (const [material, { plane, target }] of want) this.setReflection(material, plane, target);
    this.active.clear();
    for (const material of want.keys()) this.active.add(material);
  }

  dispose(): void {
    this.clear();
    for (const target of this.targets) target.dispose();
    this.targets.length = 0;
  }

  private render(renderer: Renderer, main: GPUCamera, plane: WaterPlane, target: Texture, visible: ReadonlySet<string | number> | undefined): void {
    const camera = this.camera;
    camera.fov = main.fov; camera.aspect = main.aspect; camera.near = main.near; camera.far = main.far;
    camera.updateProjectionMatrix();
    camera.setWorldMatrix(mirroredCameraMatrix(main.matrixWorld, plane, this.matrix));
    // Cull with the full frustum; draw with the near plane on the water.
    const clip: WaterPlane = { normal: plane.normal, constant: plane.constant + PLANAR_CLIP_OFFSET };
    const oblique = obliqueProjection(camera.projectionMatrix, viewSpacePlane(camera.matrixWorld, clip), this.projection);
    camera.projectionMatrix.copy(oblique);
    camera.viewProjectionMatrix.multiplyMatrices(oblique, camera.viewMatrix);
    renderer.renderStatic(camera, target, visible ?? new Set(), true, true, this.undersides);
  }

  private ensureTarget(index: number, renderer: Renderer, width: number, height: number): Texture {
    const w = Math.max(1, Math.round(width * PLANAR_REFLECTION_SCALE));
    const h = Math.max(1, Math.round(height * PLANAR_REFLECTION_SCALE));
    const current = this.targets[index];
    if (current && current.width === w && current.height === h && current.format === renderer.sceneFormat) return current;
    current?.dispose();
    return this.targets[index] = new Texture(this.device, {
      label: 'planar-reflection', size: [w, h], format: renderer.sceneFormat,
      usage: TextureUsage.RENDER_ATTACHMENT | TextureUsage.TEXTURE_BINDING,
    });
  }

  private setReflection(material: Mesh['material'], plane: WaterPlane | null, target: Texture | null): void {
    if (plane && target) {
      if (material.textures.get('reflectionMap')?.texture !== target) {
        material.setTexture('reflectionMap', { texture: target, sampler: REFLECTION_SAMPLER });
      }
      const params = material.params;
      const { normal, constant } = plane;
      const f = Math.fround;
      if (params[PARAM_PLANE] !== f(normal.x) || params[PARAM_PLANE + 1] !== f(normal.y) || params[PARAM_PLANE + 2] !== f(normal.z) || params[PARAM_PLANE + 3] !== f(constant)) {
        params[PARAM_PLANE] = normal.x; params[PARAM_PLANE + 1] = normal.y; params[PARAM_PLANE + 2] = normal.z; params[PARAM_PLANE + 3] = constant;
        material.markDataChanged();
      }
      if (!material.defines.USE_PLANAR_REFLECTION) {
        material.defines.USE_PLANAR_REFLECTION = true;
        material.markStateChanged();
      }
    } else if (material.defines.USE_PLANAR_REFLECTION) {
      delete material.defines.USE_PLANAR_REFLECTION;
      material.setTexture('reflectionMap', null);
      material.markStateChanged();
    }
  }
}
