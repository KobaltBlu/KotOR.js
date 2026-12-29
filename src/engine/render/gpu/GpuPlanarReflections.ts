import { Box3, Matrix4, Vector3 } from "@math";
import { BufferUsage, GPUCamera, Material, Mesh, MipmapGenerator, Texture, TextureUsage, fullMipCount, type MaterialTexture, type Node, type OcclusionQueryPool, type ReflectionUndersides, type Renderer } from "@gpu";
import { ReflectionViews } from "@engine/render/ReflectionViews";
import probeMeasureSource from "@engine/render/gpu/shaders/odysseyProbeMeasure.wgsl";
import glassMeasureSource from "@engine/render/gpu/shaders/odysseyGlassMeasure.wgsl";
import { easeGain, glassGain, glassMeasureLevel } from "@engine/render/gpu/glassBrightness";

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
/**
 * Material param (MaterialData params3.y, the water alpha, unused by glass)
 * glass reads: the gain its reflection is drawn at, to show as much light as
 * its envmap (see glassBrightness); below 0 until known.
 */
export const PARAM_GLASS_GAIN = 12;
/** Fallback brightness measurements in flight at once; more frames skip measuring. */
const MAX_GLASS_MEASURES = 2;
/** Oblique depth scale: keeps everything above the water inside [0, 1] depth. */
const OBLIQUE_SCALE = 0.5;
/** At most this many water planes reflect at once (each is a scene pass). */
export const MAX_WATER_PLANES = 3;
/** At most this many glass planes reflect at once (Glass Reflections: All). */
export const MAX_GLASS_PLANES = 3;
/** Glass planes reflected for each Glass Reflections value (Off, Nearest, All). */
export const GLASS_REFLECTION_PLANES = [0, 1, MAX_GLASS_PLANES] as const;
/** How far behind the glass the clip plane sits, so the frame meets its reflection. */
const GLASS_CLIP_OFFSET = 0.02;
/** How far a glass mesh's vertices may stray from its plane and still mirror. */
const GLASS_FLATNESS = 0.02;
/** Frames glass keeps its reflection after it was last seen, so it does not flicker at a wall's edge. */
export const GLASS_LINGER_FRAMES = 15;
/** A window mesh of more flat panes than this (a curved one) does not mirror. */
export const MAX_GLASS_PANES = 8;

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

/** The same plane, either way round (glass is seen from both sides). */
function samePlaneEitherSide(a: WaterPlane, b: WaterPlane): boolean {
  return samePlane(a, b) || samePlane(a, { normal: b.normal.clone().negate(), constant: -b.constant });
}

/**
 * The plane every point lies in (within GLASS_FLATNESS), at any angle, or
 * null for curved or degenerate meshes. Its normal points either way.
 */
export function flatPlane(points: readonly Vector3[]): WaterPlane | null {
  if (points.length < 3) return null;
  const a = points[0];
  // The widest triangle through the first point gives the steadiest normal.
  let b = a, far = 0;
  for (const p of points) { const d = p.distanceToSquared(a); if (d > far) { far = d; b = p; } }
  if (far < 1e-6) return null;
  const ab = b.clone().sub(a);
  const normal = new Vector3();
  const cross = new Vector3();
  let area = 0;
  for (const p of points) {
    cross.subVectors(p, a).cross(ab);
    const size = cross.lengthSq();
    if (size > area) { area = size; normal.copy(cross); }
  }
  if (area < 1e-9) return null;
  normal.normalize();
  const constant = -normal.dot(a);
  for (const p of points) if (Math.abs(normal.dot(p) + constant) > GLASS_FLATNESS) return null;
  return { normal, constant };
}

/** A flat pane of a window mesh: its plane and the triangles in it. */
export interface GlassPane {
  plane: WaterPlane;
  /** Triangle numbers within the indices read. */
  triangles: number[];
}

function onPlane(plane: WaterPlane, point: Vector3): boolean {
  return Math.abs(plane.normal.dot(point) + plane.constant) <= GLASS_FLATNESS;
}

/**
 * The flat panes the indexed triangles `index[start .. start + count)` of
 * `points` make (a bay window of panes at slight angles to each other), or
 * null when there are more than `max` (a curved window) or none.
 */
export function glassPanes(points: readonly Vector3[], index: ArrayLike<number>, start: number, count: number, max = MAX_GLASS_PANES): GlassPane[] | null {
  const panes: GlassPane[] = [];
  const slivers: number[] = [];
  const edge = new Vector3();
  for (let t = 0; t * 3 + 2 < count; t++) {
    const a = points[index[start + t * 3]], b = points[index[start + t * 3 + 1]], c = points[index[start + t * 3 + 2]];
    if (!a || !b || !c) return null;
    const normal = new Vector3().subVectors(b, a).cross(edge.subVectors(c, a));
    if (normal.lengthSq() < 1e-12) { slivers.push(t); continue; }
    normal.normalize();
    const pane = panes.find((p) => Math.abs(p.plane.normal.dot(normal)) > SAME_NORMAL && onPlane(p.plane, a) && onPlane(p.plane, b) && onPlane(p.plane, c));
    if (pane) { pane.triangles.push(t); continue; }
    if (panes.length === max) return null;
    panes.push({ plane: { normal, constant: -normal.dot(a) }, triangles: [t] });
  }
  if (!panes.length) return null;
  // Triangles with no area draw nothing: any pane will do.
  panes[0].triangles.push(...slivers);
  return panes;
}

/** Copy of `source` (render state, values and textures) for one pane of its glass. */
export function copyMaterial(source: Material, target = new Material()): Material {
  target.name = source.name;
  target.shader = source.shader;
  // The pane's own reflection stays on.
  const planar = target.defines.USE_PLANAR_REFLECTION;
  target.defines = { ...source.defines };
  if (planar) target.defines.USE_PLANAR_REFLECTION = planar;
  else delete target.defines.USE_PLANAR_REFLECTION;
  target.constants = { ...source.constants };
  target.transparent = source.transparent;
  target.blending = source.blending;
  target.depthTest = source.depthTest;
  target.depthWrite = source.depthWrite;
  target.colorWrite = source.colorWrite;
  target.side = source.side;
  target.visible = source.visible;
  target.readsSceneDepth = source.readsSceneDepth;
  target.readsSceneColor = source.readsSceneColor;
  target.distortionMask = source.distortionMask;
  target.reflectedGlow = source.reflectedGlow;
  target.backdrop = source.backdrop;
  target.markStateChanged();
  copyMaterialData(source, target);
  copyMaterialTextures(source, target);
  return target;
}

function copyMaterialData(source: Material, target: Material): void {
  target.color.copy(source.color);
  target.opacity = source.opacity;
  target.alphaTest = source.alphaTest;
  target.params.set(source.params);
  target.markDataChanged();
}

/** Every texture but the pane's own reflection. */
function copyMaterialTextures(source: Material, target: Material): void {
  for (const slot of [...target.textures.keys()]) if (slot !== 'reflectionMap' && !source.textures.has(slot)) target.textures.delete(slot);
  for (const [slot, texture] of source.textures) if (slot !== 'reflectionMap') target.textures.set(slot, texture);
  target.markTexturesChanged();
}

/** A window mesh split into one mesh per pane, each with its own copy of the material. */
interface GlassSplit {
  mesh: Mesh;
  source: Material;
  drawRange: Mesh['drawRange'];
  panes: { mesh: Mesh; material: Material }[];
  /** The source's versions last copied (data, textures, state). */
  versions: [number, number, number];
}

/** `plane` turned so that `point` is on its front side. */
export function planeFacing(plane: WaterPlane, point: Vector3): WaterPlane {
  return plane.normal.dot(point) + plane.constant >= 0 ? plane : { normal: plane.normal.clone().negate(), constant: -plane.constant };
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

/** A room's probe capture, as the probes hand it out. */
export interface GlassProbeCapture {
  cube: Pick<Texture, 'createView'>;
  /** Changes with each new capture. */
  serial: number;
}

/** Where glass finds its room's probe capture: the scene it reflects, from a fixed point. */
export interface GlassProbeSource {
  roomCapture(room: string): GlassProbeCapture | null;
}

/** A glass material's envmap and how bright it is over either side of the glass. */
interface GlassEnvmap {
  texture: MaterialTexture;
  /** The glass plane's normal: means[0] is over the side it points to, means[1] the other. */
  normal: Vector3;
  means: [number, number] | null;
  requested: boolean;
  room: string;
  /** The room probe's capture measured over each side, for that capture; null without one. */
  scene: { capture: GlassProbeCapture; serial: number; means: [number, number] | null } | null;
  /** The reflection's own brightness (no probe), as last measured; -1 before. */
  fallback: number;
  /** The gain as drawn, eased toward the latest; -1 before there is one. */
  gain: number;
}

/**
 * The mean of `means` (over the side `normal` points to, then the other) on
 * the side `facing` (a plane normal toward the eye), or -1 without them.
 */
export function glassSideMean(envmap: { normal: Vector3; means: [number, number] | null } | undefined | null, facing: Vector3): number {
  if (!envmap?.means) return -1;
  return envmap.normal.dot(facing) >= 0 ? envmap.means[0] : envmap.means[1];
}

interface WaterSurface {
  room: string;
  material: Mesh['material'];
  box: Box3;
  plane: WaterPlane;
  /** Glass: the mesh, whose drawn samples say whether it shows. */
  mesh?: Mesh;
}

/**
 * Whether glass shows this frame: some of it passed the depth test (nothing
 * opaque hid all of it) in a frame read back within GLASS_LINGER_FRAMES
 * (`seen` holds the frame it last did, by mesh). Occlusion queries only tell
 * none from some, not how much. Before any frame is read back, all glass
 * counts as showing.
 */
export function glassShows(mesh: Mesh, occlusion: Pick<OcclusionQueryPool, 'samples'> | null, seen: Map<Mesh, number>, frame: number): boolean {
  const samples = occlusion?.samples(mesh);
  if (samples === undefined) return true;
  if (samples > 0) seen.set(mesh, frame);
  const last = seen.get(mesh);
  return last !== undefined && frame - last <= GLASS_LINGER_FRAMES;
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

/**
 * The planes of the glass the camera can see, each turned toward the eye,
 * nearest first and at most `max`.
 */
export function pickGlassPlanes(surfaces: readonly Pick<WaterSurface, 'room' | 'box' | 'plane'>[], camera: GPUCamera, visible?: ReadonlySet<string | number>, max = MAX_GLASS_PLANES): WaterPlane[] {
  if (max <= 0) return [];
  const eye = camera.position;
  return pickWaterPlanes(surfaces.map((surface) => ({ ...surface, plane: planeFacing(surface.plane, eye) })), camera, visible, max);
}

/** The plane of the nearest water the camera can see, or null. */
export function pickWaterPlane(surfaces: readonly Pick<WaterSurface, 'room' | 'box' | 'plane'>[], camera: GPUCamera, visible?: ReadonlySet<string | number>): WaterPlane | null {
  return pickWaterPlanes(surfaces, camera, visible, 1)[0] ?? null;
}

/**
 * Planar reflections (Enhanced Graphics): each frame the scene is drawn from
 * the camera mirrored in each visible water plane (the sea and a pool above
 * it each get their own) and, with Glass Reflections, in the nearest flat
 * windows, and the water or glass in that plane reflects it in place of its
 * envmap, characters and placeables included.
 */
export class GpuPlanarReflections {
  /** Water Reflections. */
  enabled = false;
  /** How many glass planes reflect (Glass Reflections: 0 off). */
  glassPlanes = 0;
  /** How the reflection fills the gaps under one-sided level meshes (the Reflection Undersides option). */
  undersides: ReflectionUndersides = 'off';
  private readonly surfaces: WaterSurface[] = [];
  private readonly glass: WaterSurface[] = [];
  /** Whether the area has any surface that may reflect the scene from another viewpoint. */
  get reflects(): boolean {
    return this.surfaces.length > 0 || this.glass.length > 0;
  }
  /** Each glass material's plane, or null when its meshes are curved or lie in more than one. */
  private readonly glassPlane = new Map<Mesh['material'], WaterPlane | null>();
  /** The frame each glass mesh last drew enough to reflect. */
  private readonly glassSeen = new Map<Mesh, number>();
  /** Window meshes split into panes, put back on clear. */
  private readonly splits: GlassSplit[] = [];
  private frame = 0;
  /** Glass planes reflected last frame. */
  glassPlanesDrawn = 0;
  private readonly camera = new GPUCamera(55, 1, 0.1, 1000, true);
  private readonly matrix = new Matrix4();
  private readonly projection = new Matrix4();
  private readonly targets: Texture[] = [];
  private readonly active = new Set<Mesh['material']>();
  /** The water planes reflected last frame, nearest first. */
  planes: WaterPlane[] = [];
  /** Each room's VIS: the rooms it sees. */
  private readonly linked = new Map<string, () => readonly string[]>();
  /** The rooms each reflection pass draws, by target. */
  private readonly groups: Set<string | number>[] = [];
  /** Each glass material's envmap, measured to match its reflection's brightness to. */
  private readonly glassEnvmaps = new Map<Mesh['material'], GlassEnvmap>();
  /** Bumped on clear, so a measurement of the last area's envmaps is dropped. */
  private serial = 0;
  private mipmaps: MipmapGenerator | null = null;
  private measurePipeline: GPUComputePipeline | null = null;
  private measureSampler: GPUSampler | null = null;
  private glassMeasurePipeline: GPUComputePipeline | null = null;
  private glassMeasuresInFlight = 0;
  /** When update last ran (seconds), for easing; below 0 before the first. */
  private lastTime = -1;
  /** The room probes, which give glass a steady scene brightness to match. */
  probes: GlassProbeSource | null = null;

  constructor(private readonly device: GPUDevice) {}

  /**
   * Track a built room's water and glass (with an envmap; the rest has
   * nothing to reflect into). Glass is see-through and not water. `linked`
   * gives the rooms its VIS says it sees: what its glass and water reflect.
   */
  addRoom(name: string, group: Node, linked: () => readonly string[] = () => []): void {
    this.linked.set(name, linked);
    group.updateMatrixWorld(true);
    // Gathered first: splitting glass adds pane meshes to the tree.
    const meshes: Mesh[] = [];
    group.traverse((node) => { if (node instanceof Mesh) meshes.push(node); });
    meshes.forEach((node) => {
      const material = node.material;
      if (!material.defines.USE_ENVMAP || material.defines.USE_ENVMAP_SPHERE) return;
      if (!material.defines.USE_WATER) {
        if (material.transparent) this.addGlass(name, node);
        return;
      }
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

  private addGlass(room: string, mesh: Mesh): void {
    const material = mesh.material;
    const geometry = mesh.geometry;
    if (!geometry.hasAttribute('position')) return;
    const box = (geometry.boundingBox ?? geometry.computeBoundingBox()).clone().applyMatrix4(mesh.matrixWorld);
    if (box.isEmpty()) return;
    const points: Vector3[] = [];
    geometry.forEachPosition((v) => { points.push(v.clone().applyMatrix4(mesh.matrixWorld)); });
    const plane = flatPlane(points);
    if (!plane) {
      // A window of flat panes at angles to each other: each pane gets a
      // mesh and a material of its own, to mirror in its own plane.
      const panes = geometry.index ? glassPanes(points, geometry.index, mesh.drawStart, mesh.drawCount) : null;
      if (panes && panes.length > 1) this.splitGlass(room, mesh, panes, box);
      else this.glassPlane.set(material, null);
      return;
    }
    this.addPane(room, mesh, plane, box);
  }

  private addPane(room: string, mesh: Mesh, plane: WaterPlane, box: Box3): void {
    const material = mesh.material;
    // Glass mirrors only where all of its material lies in one plane: the
    // reflection is the whole view mirrored in that plane.
    const known = this.glassPlane.get(material);
    if (known === null || (known && !samePlaneEitherSide(known, plane))) {
      this.glassPlane.set(material, null);
      return;
    }
    if (!known) this.glassPlane.set(material, plane);
    // The envmap as built: probes later put their capture in its place.
    const envmap = material.textures.get('envMap');
    if (envmap && !this.glassEnvmaps.has(material)) {
      this.glassEnvmaps.set(material, { texture: envmap, normal: plane.normal.clone(), means: null, requested: false, room, scene: null, fallback: -1, gain: -1 });
    }
    // Only glass that draws (nothing opaque hides it) is worth a reflection.
    mesh.queryOcclusion = true;
    this.glass.push({ room, material, box, plane, mesh });
  }

  /**
   * Draw `mesh` as one mesh per pane: its indices are put in pane order,
   * it draws the first pane and a child mesh each other one, each with a
   * copy of the material that update() keeps in step with the original.
   */
  private splitGlass(room: string, mesh: Mesh, panes: GlassPane[], box: Box3): void {
    const geometry = mesh.geometry;
    const index = geometry.index!;
    const start = mesh.drawStart;
    const ordered: number[] = [];
    for (const pane of panes) for (const t of pane.triangles) ordered.push(index[start + t * 3], index[start + t * 3 + 1], index[start + t * 3 + 2]);
    index.set(ordered, start);
    geometry.markDataChanged();
    const source = mesh.material;
    const split: GlassSplit = { mesh, source, drawRange: mesh.drawRange, panes: [], versions: [source.version, source.textureVersion, source.stateVersion] };
    let offset = start;
    panes.forEach((pane, i) => {
      const material = copyMaterial(source);
      const count = pane.triangles.length * 3;
      let target = mesh;
      if (i === 0) {
        mesh.material = material;
      } else {
        target = new Mesh(geometry, material);
        target.name = `${mesh.name}_pane${i}`;
        target.bundleGroup = mesh.bundleGroup;
        target.pickable = mesh.pickable;
        target.renderOrder = mesh.renderOrder;
        target.order = mesh.order;
        target.layers.mask = mesh.layers.mask;
        target.lights = mesh.lights;
        mesh.add(target);
        target.updateMatrixWorld(true);
      }
      target.drawRange = { start: offset, count };
      offset += count;
      split.panes.push({ mesh: target, material });
      this.addPane(room, target, pane.plane, box);
    });
    this.splits.push(split);
  }

  /** Keep each pane's material as its window's: the model and probes change the original. */
  private syncSplits(): void {
    for (const split of this.splits) {
      const { source, versions } = split;
      const data = source.version !== versions[0], textures = source.textureVersion !== versions[1], state = source.stateVersion !== versions[2];
      for (const { mesh, material } of split.panes) {
        if (state) copyMaterial(source, material);
        else {
          if (data) copyMaterialData(source, material);
          if (textures) copyMaterialTextures(source, material);
        }
        if (mesh !== split.mesh) mesh.lights = split.mesh.lights;
      }
      split.versions = [source.version, source.textureVersion, source.stateVersion];
    }
  }

  clear(): void {
    ReflectionViews.clear();
    for (const material of this.active) this.setReflection(material, null, null);
    this.active.clear();
    this.surfaces.length = 0;
    for (const surface of this.glass) if (surface.mesh) surface.mesh.queryOcclusion = false;
    this.glass.length = 0;
    for (const { mesh, source, drawRange, panes } of this.splits) {
      for (const pane of panes) if (pane.mesh !== mesh) mesh.remove(pane.mesh);
      mesh.material = source;
      mesh.drawRange = drawRange;
    }
    this.splits.length = 0;
    this.linked.clear();
    this.glassEnvmaps.clear();
    this.serial++;
    this.lastTime = -1;
    this.glassPlane.clear();
    this.glassSeen.clear();
    this.glassPlanesDrawn = 0;
    this.planes = [];
  }

  get surfaceCount(): number { return this.surfaces.length; }

  /** Flat glass surfaces that can mirror. */
  get glassSurfaceCount(): number { return this.glassSurfaces().length; }

  private glassSurfaces(): WaterSurface[] {
    return this.glass.filter((surface) => this.glassPlane.get(surface.material));
  }

  /**
   * Before the frame: pick the visible water nearest `camera`, draw its
   * reflection, and point the water in that plane to it. A frame of two
   * cameras calls it before each: for the `first` it takes all glass as
   * showing (what hides glass is only known for the camera on screen), and
   * the `second` adds its views to the first's.
   */
  update(renderer: Renderer, camera: GPUCamera, visible: ReadonlySet<string | number> | undefined, width: number, height: number, turn: 'only' | 'first' | 'second' = 'only'): void {
    const planes = this.enabled ? pickWaterPlanes(this.surfaces, camera, visible) : [];
    this.planes = planes;
    this.frame++;
    this.syncSplits();
    const glass = this.glassPlanes > 0 ? this.glassSurfaces().filter((surface) => glassShows(surface.mesh!, turn === 'first' ? null : renderer.occlusion, this.glassSeen, this.frame)) : [];
    const glassPlanes = glass.length ? pickGlassPlanes(glass, camera, visible, this.glassPlanes) : [];
    this.glassPlanesDrawn = glassPlanes.length;
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    const elapsed = this.lastTime < 0 ? 0 : now - this.lastTime;
    this.lastTime = now;
    if (glassPlanes.length) { this.measureGlassEnvmaps(); this.measureGlassScenes(); }
    const eye = camera.position;
    const want = new Map<Mesh['material'], { plane: WaterPlane | null; target: Texture; gain?: number }>();
    /** Glass reflections with no probe to match: measured from the reflection itself. */
    const unmatched: { target: Texture; materials: Mesh['material'][] }[] = [];
    let index = 0;
    // The views drawn now keep what they see drawn next frame, on screen or not.
    if (turn !== 'second') ReflectionViews.clear();
    const reflect = (surfaces: readonly WaterSurface[], plane: WaterPlane, isGlass: boolean): void => {
      const materials: Mesh['material'][] = [];
      // The reflection shows what the glass or water sees, not the player's
      // room: its rooms' VIS on top of what is drawn on screen (rooms round
      // a curved walkway that the player's room does not see).
      const groups = (this.groups[index] ??= new Set());
      groups.clear();
      if (visible) for (const room of visible) groups.add(room);
      const seen = new Set<string>();
      for (const surface of surfaces) {
        if (want.has(surface.material)) continue;
        if (!samePlane(isGlass ? planeFacing(surface.plane, eye) : surface.plane, plane)) continue;
        if (visible && !visible.has(surface.room)) continue;
        materials.push(surface.material);
        if (seen.has(surface.room)) continue;
        seen.add(surface.room);
        for (const room of this.linked.get(surface.room)?.() ?? []) groups.add(room);
      }
      if (!materials.length) return;
      const target = this.ensureTarget(index++, renderer, width, height);
      this.render(renderer, camera, plane, target, visible ? groups : undefined, isGlass);
      ReflectionViews.addRooms(groups);
      if (!isGlass) {
        for (const material of materials) want.set(material, { plane, target });
        return;
      }
      // Glass lies in its plane throughout, so it needs no plane to test against.
      const noProbe: Mesh['material'][] = [];
      for (const material of materials) {
        const envmap = this.glassEnvmaps.get(material);
        want.set(material, { plane: null, target, gain: this.glassGainFor(envmap, plane.normal, elapsed) });
        if (envmap && !envmap.scene?.means) noProbe.push(material);
      }
      if (noProbe.length) unmatched.push({ target, materials: noProbe });
    };
    for (const plane of planes) reflect(this.surfaces, plane, false);
    for (const plane of glassPlanes) reflect(glass, plane, true);
    if (unmatched.length) this.measureGlassReflections(unmatched);
    for (const material of this.active) if (!want.has(material)) this.setReflection(material, null, null);
    for (const [material, { plane, target, gain }] of want) this.setReflection(material, plane, target, gain);
    this.active.clear();
    for (const material of want.keys()) this.active.add(material);
  }

  dispose(): void {
    this.clear();
    for (const target of this.targets) target.dispose();
    this.targets.length = 0;
  }

  private render(renderer: Renderer, main: GPUCamera, plane: WaterPlane, target: Texture, visible: ReadonlySet<string | number> | undefined, isGlass: boolean): void {
    const camera = this.camera;
    camera.fov = main.fov; camera.aspect = main.aspect; camera.near = main.near; camera.far = main.far;
    camera.updateProjectionMatrix();
    camera.setWorldMatrix(mirroredCameraMatrix(main.matrixWorld, plane, this.matrix));
    ReflectionViews.add(camera.frustum);
    // Cull with the full frustum; draw with the near plane on the water or glass.
    const clip: WaterPlane = { normal: plane.normal, constant: plane.constant + (isGlass ? GLASS_CLIP_OFFSET : PLANAR_CLIP_OFFSET) };
    const oblique = obliqueProjection(camera.projectionMatrix, viewSpacePlane(camera.matrixWorld, clip), this.projection);
    camera.projectionMatrix.copy(oblique);
    camera.viewProjectionMatrix.multiplyMatrices(oblique, camera.viewMatrix);
    // Undersides only show from below water; glass looks across the room.
    renderer.renderStatic(camera, target, visible ?? new Set(), true, true, isGlass ? 'off' : this.undersides);
  }

  private ensureTarget(index: number, renderer: Renderer, width: number, height: number): Texture {
    const w = Math.max(1, Math.round(width * PLANAR_REFLECTION_SCALE));
    const h = Math.max(1, Math.round(height * PLANAR_REFLECTION_SCALE));
    const current = this.targets[index];
    if (current && current.width === w && current.height === h && current.format === renderer.sceneFormat) return current;
    current?.dispose();
    return this.targets[index] = new Texture(this.device, {
      label: 'planar-reflection', size: [w, h], format: renderer.sceneFormat, mipLevelCount: fullMipCount(w, h),
      usage: TextureUsage.RENDER_ATTACHMENT | TextureUsage.TEXTURE_BINDING,
    });
  }

  /**
   * The gain glass is drawn at this frame, seen from the side `facing`:
   * its envmap's brightness over its scene's (the room probe's, steady, or
   * else the reflection's own), eased toward from last frame's.
   */
  private glassGainFor(envmap: GlassEnvmap | undefined, facing: Vector3, elapsed: number): number {
    if (!envmap) return -1;
    const scene = envmap.scene?.means ? glassSideMean({ normal: envmap.normal, means: envmap.scene.means }, facing) : envmap.fallback;
    const target = glassGain(glassSideMean(envmap, facing), scene);
    envmap.gain = target === null ? -1 : easeGain(envmap.gain, target, elapsed);
    return envmap.gain;
  }

  /**
   * Measure each glass envmap not yet measured, over both sides of its glass
   * (the probes' measure), for its reflection to be scaled to.
   */
  private measureGlassEnvmaps(): void {
    const pending = [...this.glassEnvmaps.values()].filter((envmap) => !envmap.requested);
    if (!pending.length) return;
    for (const envmap of pending) envmap.requested = true;
    this.measureCubes(pending.map((envmap) => ({
      cube: envmap.texture.texture, normal: envmap.normal,
      done: (means) => { envmap.means = means; },
    })));
  }

  /**
   * Measure each glass room's probe capture over both sides of the glass,
   * again whenever the probe is captured again (day and night, fog): the
   * steady scene brightness glass matches its envmap to.
   */
  private measureGlassScenes(): void {
    const jobs: Parameters<GpuPlanarReflections['measureCubes']>[0] = [];
    for (const envmap of this.glassEnvmaps.values()) {
      const capture = this.probes?.roomCapture(envmap.room) ?? null;
      if (!capture) { envmap.scene = null; continue; }
      if (envmap.scene && envmap.scene.capture.cube === capture.cube && envmap.scene.serial === capture.serial) continue;
      // The last capture's means stay until the new one's arrive.
      const scene = { capture, serial: capture.serial, means: envmap.scene?.means ?? null };
      envmap.scene = scene;
      jobs.push({ cube: capture.cube, normal: envmap.normal, done: (means) => { if (envmap.scene === scene) scene.means = means; } });
    }
    if (jobs.length) this.measureCubes(jobs);
  }

  /**
   * Measure cube maps over both sides of a plane (the probes' measure):
   * `done` gets the mean luminance over the side `normal` points to, then
   * the other. Answers for an area since cleared are dropped.
   */
  private measureCubes(jobs: { cube: Pick<Texture, 'createView'>; normal: Vector3; done: (means: [number, number]) => void }[]): void {
    const device = this.device;
    const pipeline = this.measurePipeline ??= device.createComputePipeline({
      label: 'glass-envmap-measure',
      layout: 'auto',
      compute: { module: device.createShaderModule({ label: 'glass-envmap-measure', code: probeMeasureSource }), entryPoint: 'main' },
    });
    const sampler = this.measureSampler ??= device.createSampler({ label: 'glass-envmap-measure', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
    const bytes = jobs.length * 2 * 8;
    const results = device.createBuffer({ label: 'glass-envmap-measure', size: bytes, usage: BufferUsage.STORAGE | BufferUsage.COPY_SRC });
    const readback = device.createBuffer({ label: 'glass-envmap-measure-read', size: bytes, usage: BufferUsage.MAP_READ | BufferUsage.COPY_DST });
    const uniforms: GPUBuffer[] = [];
    const encoder = device.createCommandEncoder({ label: 'glass-envmap-measure' });
    const pass = encoder.beginComputePass({ label: 'glass-envmap-measure' });
    pass.setPipeline(pipeline);
    jobs.forEach((job, k) => {
      for (let side = 0; side < 2; side++) {
        const sign = side === 0 ? 1 : -1;
        const uniform = device.createBuffer({ label: 'glass-envmap-measure-job', size: 32, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
        const data = new ArrayBuffer(32);
        new Float32Array(data, 0, 4).set([job.normal.x * sign, job.normal.y * sign, job.normal.z * sign, 1]);
        new Uint32Array(data, 16, 4).set([k * 2 + side, 0, 0, 0]);
        device.queue.writeBuffer(uniform, 0, data);
        uniforms.push(uniform);
        pass.setBindGroup(0, device.createBindGroup({
          label: 'glass-envmap-measure',
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: job.cube.createView({ dimension: 'cube' }) },
            { binding: 1, resource: sampler },
            { binding: 2, resource: { buffer: uniform } },
            { binding: 3, resource: { buffer: results } },
          ],
        }));
        pass.dispatchWorkgroups(1);
      }
    });
    pass.end();
    encoder.copyBufferToBuffer(results, 0, readback, 0, bytes);
    device.queue.submit([encoder.finish()]);
    const serial = this.serial;
    const done = (): void => { results.destroy(); for (const uniform of uniforms) uniform.destroy(); };
    readback.mapAsync(GPUMapMode.READ).then(() => {
      const sums = new Float32Array(readback.getMappedRange().slice(0));
      readback.unmap();
      readback.destroy();
      done();
      if (serial !== this.serial) return;
      const mean = (at: number): number => sums[at + 1] > 0 ? sums[at] / sums[at + 1] : 0;
      jobs.forEach((job, k) => job.done([mean(k * 4), mean(k * 4 + 2)]));
    }, () => { readback.destroy(); done(); });
  }

  /**
   * Measure glass reflections whose room has no probe capture: each one's
   * mean over what it drew, from a small mip, for the gain next frames.
   */
  private measureGlassReflections(jobs: { target: Texture; materials: Mesh['material'][] }[]): void {
    if (this.glassMeasuresInFlight >= MAX_GLASS_MEASURES) return;
    const device = this.device;
    const pipeline = this.glassMeasurePipeline ??= device.createComputePipeline({
      label: 'glass-reflection-measure',
      layout: 'auto',
      compute: { module: device.createShaderModule({ label: 'glass-reflection-measure', code: glassMeasureSource }), entryPoint: 'main' },
    });
    const bytes = jobs.length * 8;
    const results = device.createBuffer({ label: 'glass-reflection-measure', size: bytes, usage: BufferUsage.STORAGE | BufferUsage.COPY_SRC });
    const readback = device.createBuffer({ label: 'glass-reflection-measure-read', size: bytes, usage: BufferUsage.MAP_READ | BufferUsage.COPY_DST });
    const uniforms: GPUBuffer[] = [];
    // The measure reads a small mip of each reflection.
    for (const { target } of jobs) if ((target.handle.mipLevelCount ?? 1) > 1) (this.mipmaps ??= new MipmapGenerator(device)).generate(target);
    const encoder = device.createCommandEncoder({ label: 'glass-reflection-measure' });
    const pass = encoder.beginComputePass({ label: 'glass-reflection-measure' });
    pass.setPipeline(pipeline);
    jobs.forEach(({ target }, k) => {
      const uniform = device.createBuffer({ label: 'glass-reflection-measure-job', size: 16, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
      device.queue.writeBuffer(uniform, 0, new Uint32Array([k, glassMeasureLevel(target.width, target.height, target.handle.mipLevelCount ?? 1), 0, 0]));
      uniforms.push(uniform);
      pass.setBindGroup(0, device.createBindGroup({
        label: 'glass-reflection-measure',
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: target.createView() },
          { binding: 1, resource: { buffer: uniform } },
          { binding: 2, resource: { buffer: results } },
        ],
      }));
      pass.dispatchWorkgroups(1);
    });
    pass.end();
    encoder.copyBufferToBuffer(results, 0, readback, 0, bytes);
    device.queue.submit([encoder.finish()]);
    this.glassMeasuresInFlight++;
    const serial = this.serial;
    const done = (): void => { this.glassMeasuresInFlight--; results.destroy(); for (const uniform of uniforms) uniform.destroy(); };
    readback.mapAsync(GPUMapMode.READ).then(() => {
      const sums = new Float32Array(readback.getMappedRange().slice(0));
      readback.unmap();
      readback.destroy();
      done();
      if (serial !== this.serial) return;
      jobs.forEach(({ materials }, k) => {
        // Nothing drawn at all reads as black: the envmap shows.
        const mean = sums[k * 2 + 1] > 0 ? sums[k * 2] / sums[k * 2 + 1] : 0;
        for (const material of materials) {
          const envmap = this.glassEnvmaps.get(material);
          if (envmap) envmap.fallback = mean;
        }
      });
    }, () => { readback.destroy(); done(); });
  }

  /**
   * Point `material` to a reflection (`plane` for water, null for glass,
   * with the gain it is drawn at), or off it with no target.
   */
  private setReflection(material: Mesh['material'], plane: WaterPlane | null, target: Texture | null, gain?: number): void {
    if (target) {
      if (material.textures.get('reflectionMap')?.texture !== target) {
        material.setTexture('reflectionMap', { texture: target, sampler: REFLECTION_SAMPLER });
      }
      if (gain !== undefined && material.params[PARAM_GLASS_GAIN] !== Math.fround(gain)) {
        material.params[PARAM_GLASS_GAIN] = gain;
        material.markDataChanged();
      }
      if (plane) {
        const params = material.params;
        const { normal, constant } = plane;
        const f = Math.fround;
        if (params[PARAM_PLANE] !== f(normal.x) || params[PARAM_PLANE + 1] !== f(normal.y) || params[PARAM_PLANE + 2] !== f(normal.z) || params[PARAM_PLANE + 3] !== f(constant)) {
          params[PARAM_PLANE] = normal.x; params[PARAM_PLANE + 1] = normal.y; params[PARAM_PLANE + 2] = normal.z; params[PARAM_PLANE + 3] = constant;
          material.markDataChanged();
        }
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
