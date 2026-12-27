import { Color, Matrix3, Matrix4, Vector3 } from "@math";
import { BUMP_FRAME_ATTRIBUTES, Texture, TextureUsage, type Mesh, type Node } from "@gpu";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import { ModulePlaceableAnimState } from "@core/enums/module/ModulePlaceableAnimState";
import { odysseyPointAttenuation } from "@engine/render/odysseyLighting";
import type { GpuOdysseyLight, GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";

/** Lightmap resolution bounds per baked mesh. */
export const BAKE_MIN_RESOLUTION = 16;
export const BAKE_MAX_RESOLUTION = 128;
/** Texels along one triangle chart's edge, before padding. */
const CHART_EDGE_TEXELS = 8;
/** Dilation passes spreading chart texels into the gutters (no seams under filtering). */
const DILATE_PASSES = 6;
/** Seconds a placeable rests before its animated parts are frozen into the bake. */
export const IDLE_REBAKE_SECONDS = 0.5;
/** Placeable models baked per frame (spreads the CPU cost of an area load). */
const BAKES_PER_FRAME = 4;

/** Interleaved static vertex: position, normal, uv, uv1 (lightmap). */
const FLOATS = 10;
const STRIDE = FLOATS * 4;

/** Area lighting the bake starts from. */
export interface BakeEnvironment {
  /** Area ambient plus sun ambient. */
  ambient: { r: number; g: number; b: number };
  sunColor: { r: number; g: number; b: number };
  /** Unit direction towards the sun. */
  sunDirection: { x: number; y: number; z: number };
}

/** A static light baked into placeables. */
export interface BakeLight {
  position: Vector3;
  radius: number;
  /** Colour × multiplier. */
  color: { r: number; g: number; b: number };
  ambient: boolean;
}

/**
 * Lightmap resolution for a mesh: its object's largest extent at 24 texels
 * per metre, or enough for an 8-texel chart per triangle, clamped to 16–128.
 */
export function bakeResolution(extent: number, triangles: number): number {
  const byExtent = Math.round(Math.max(extent, 0.25) * 24);
  const grid = Math.max(1, Math.ceil(Math.sqrt(Math.max(1, triangles))));
  return Math.max(BAKE_MIN_RESOLUTION, Math.min(BAKE_MAX_RESOLUTION, Math.max(byExtent, grid * CHART_EDGE_TEXELS)));
}

/** Gutter inside each chart cell: never inverts a chart (pad < half a cell). */
export function chartPad(cell: number, resolution: number): number {
  const desired = Math.max(cell * 0.08, 1.5 / Math.max(1, resolution));
  const maxPad = Math.max(0, cell * 0.45 - 0.5 / Math.max(1, resolution));
  return Math.min(desired, maxPad);
}

/**
 * One right-triangle chart per triangle on a square grid: triangle t's
 * three corners get (u0,v0), (u1,v0), (u0,v1) of its padded cell.
 */
export function chartUVs(triangles: number, resolution: number): Float32Array {
  const uv = new Float32Array(triangles * 6);
  const grid = Math.max(1, Math.ceil(Math.sqrt(Math.max(1, triangles))));
  const cell = 1 / grid;
  const pad = chartPad(cell, resolution);
  for (let t = 0; t < triangles; t++) {
    const gx = t % grid, gy = (t / grid) | 0;
    const u0 = gx * cell + pad, v0 = gy * cell + pad;
    const u1 = (gx + 1) * cell - pad, v1 = (gy + 1) * cell - pad;
    uv.set([u0, v0, u1, v0, u0, v1], t * 6);
  }
  return uv;
}

const _p = new Vector3();
const _n = new Vector3();
const _toLight = new Vector3();

/**
 * Rasterize irradiance into an RGBA float lightmap: per texel, the area
 * ambient, the sun (N·L) and each static light (attenuated, N·L unless it
 * is ambient) at the world point and normal the texel's chart maps to.
 * `positions` / `normals` are world-space, three per triangle; `uv` the
 * charts from {@link chartUVs}. Uncovered texels take their neighbours'.
 */
export function rasterizeIrradiance(
  positions: Float32Array, normals: Float32Array, uv: Float32Array,
  resolution: number, env: BakeEnvironment, lights: readonly BakeLight[],
): Float32Array {
  const w = resolution, h = resolution;
  const data = new Float32Array(w * h * 4);
  const filled = new Uint8Array(w * h);
  const { ambient, sunColor, sunDirection } = env;
  for (let i = 0; i < w * h; i++) data.set([saturate(ambient.r), saturate(ambient.g), saturate(ambient.b), 1], i * 4);
  const sunOn = sunColor.r + sunColor.g + sunColor.b > 0;
  const triangles = Math.floor(positions.length / 9);
  for (let t = 0; t < triangles; t++) {
    const u0 = uv[t * 6], v0 = uv[t * 6 + 1], u1 = uv[t * 6 + 2], v1 = uv[t * 6 + 3], u2 = uv[t * 6 + 4], v2 = uv[t * 6 + 5];
    const denom = (u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0);
    if (Math.abs(denom) < 1e-12) continue;
    const x0 = Math.max(0, Math.floor(Math.min(u0, u1, u2) * w)), x1 = Math.min(w - 1, Math.ceil(Math.max(u0, u1, u2) * w));
    const y0 = Math.max(0, Math.floor(Math.min(v0, v1, v2) * h)), y1 = Math.min(h - 1, Math.ceil(Math.max(v0, v1, v2) * h));
    const o = t * 9;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const u = (x + 0.5) / w, v = (y + 0.5) / h;
        const du = u - u0, dv = v - v0;
        const b1 = (du * (v2 - v0) - (u2 - u0) * dv) / denom;
        const b2 = ((u1 - u0) * dv - du * (v1 - v0)) / denom;
        const b0 = 1 - b1 - b2;
        if (b0 < -0.01 || b1 < -0.01 || b2 < -0.01) continue;
        _p.set(
          positions[o] * b0 + positions[o + 3] * b1 + positions[o + 6] * b2,
          positions[o + 1] * b0 + positions[o + 4] * b1 + positions[o + 7] * b2,
          positions[o + 2] * b0 + positions[o + 5] * b1 + positions[o + 8] * b2,
        );
        _n.set(
          normals[o] * b0 + normals[o + 3] * b1 + normals[o + 6] * b2,
          normals[o + 1] * b0 + normals[o + 4] * b1 + normals[o + 7] * b2,
          normals[o + 2] * b0 + normals[o + 5] * b1 + normals[o + 8] * b2,
        ).normalize();
        let r = ambient.r, g = ambient.g, b = ambient.b;
        if (sunOn) {
          const ndl = Math.max(0, _n.x * sunDirection.x + _n.y * sunDirection.y + _n.z * sunDirection.z);
          r += sunColor.r * ndl; g += sunColor.g * ndl; b += sunColor.b * ndl;
        }
        for (const light of lights) {
          const atten = odysseyPointAttenuation(_p.distanceTo(light.position), light.radius);
          if (atten <= 0) continue;
          let k = atten;
          if (!light.ambient) {
            k *= Math.max(0, _n.dot(_toLight.subVectors(light.position, _p).normalize()));
            if (k <= 0) continue;
          }
          r += light.color.r * k; g += light.color.g * k; b += light.color.b * k;
        }
        // Stored as a vertex colour by the original bake: each channel saturates at 1.
        const pix = y * w + x;
        data[pix * 4] = saturate(r); data[pix * 4 + 1] = saturate(g); data[pix * 4 + 2] = saturate(b);
        filled[pix] = 1;
      }
    }
  }
  dilate(data, filled, w, h, DILATE_PASSES);
  return data;
}

function saturate(value: number): number {
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}

/** Grow covered texels into uncovered neighbours, `passes` rings deep. */
export function dilate(data: Float32Array, filled: Uint8Array, w: number, h: number, passes: number): void {
  const next = new Uint8Array(filled.length);
  for (let pass = 0; pass < passes; pass++) {
    next.set(filled);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (filled[i]) continue;
        let r = 0, g = 0, b = 0, n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const ni = ny * w + nx;
            if (!filled[ni]) continue;
            r += data[ni * 4]; g += data[ni * 4 + 1]; b += data[ni * 4 + 2]; n++;
          }
        }
        if (n) {
          data[i * 4] = r / n; data[i * 4 + 1] = g / n; data[i * 4 + 2] = b / n; data[i * 4 + 3] = 1;
          next[i] = 1;
        }
      }
    }
    filled.set(next);
  }
}

const _f32 = new Float32Array(1);
const _u32 = new Uint32Array(_f32.buffer);

/** IEEE half-float bits for a float (round to nearest, clamps to ±65504). */
export function toHalf(value: number): number {
  _f32[0] = value;
  const x = _u32[0];
  const sign = (x >>> 16) & 0x8000;
  const exp = ((x >>> 23) & 0xff) - 127 + 15;
  const mant = x & 0x7fffff;
  if (exp <= 0) {
    if (exp < -10) return sign;
    const m = (mant | 0x800000) >> (1 - exp);
    return sign | ((m + 0x1000) >> 13);
  }
  if (exp >= 31) return sign | 0x7bff;
  const half = sign | (exp << 10) | ((mant + 0x1000) >> 13);
  return (half & 0x7fff) >= 0x7c00 ? sign | 0x7bff : half;
}

/** Materials whose lightmap is a runtime bake (not authored in the MDL). */
const runtimeLightmapped = new WeakSet<object>();

const LIGHTMAP_SAMPLER: GPUSamplerDescriptor = { magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' };

interface BakedMesh {
  mesh: Mesh;
  texture: Texture;
  /** Part of an animated transform chain: only baked while the pose is frozen. */
  animated: boolean;
}

interface PlaceableState {
  model: GpuOdysseyModel;
  baked: BakedMesh[];
  /** The placement and lighting the static parts were baked for (see {@link writeBakeKey}); null before the first bake. */
  bakedKey: Float64Array | null;
  idle: number;
  poseFrozen: boolean;
  /** Counting idle time towards a pose freeze. */
  tracking: boolean;
  /** The placeable's animation state last frame (a change is activity). */
  animState: number | undefined;
}

/** What a placeable exposes to the baker. */
export interface BakePlaceable {
  animStateInfo?: { currentAnimState?: number };
}

const _normalMatrix = new Matrix3();

/**
 * Runtime lightmaps for placeables, as the original renderer baked them: the
 * area ambient, the sun and every static (type 0) light are rasterized into
 * a small float lightmap per mesh on auto-generated charts, and the mesh
 * draws `diffuse × (baked + its nearest dynamic lights + self-illum)`.
 * Skins and danglies stay dynamically lit; parts on animated transform
 * chains (lids, doors of a footlocker) join the bake once the placeable has
 * rested for {@link IDLE_REBAKE_SECONDS} and leave it again when it moves
 * or its open/close state changes, staying dynamic while that clip plays. Meshes with an authored lightmap keep it.
 *
 * Static lights that also light dynamic objects are left out of the bake:
 * the nearest-light selection already adds them.
 */
export class GpuPlaceableLightmaps {
  private readonly states = new Map<object, PlaceableState>();
  private readonly animatedMeshes = new WeakMap<GpuOdysseyModel, Set<Mesh>>();
  private readonly live = new Set<object>();
  private readonly key = new Float64Array(BAKE_KEY_LENGTH);

  constructor(private readonly device: GPUDevice) {}

  /**
   * Advance every placeable's bake: (re)bake static parts when it is new,
   * moved or the lighting changed; freeze animated parts after a rest;
   * thaw them on activity. `lights` are the scene's static lights.
   */
  update(placeables: Iterable<[BakePlaceable, GpuOdysseyModel]>, env: BakeEnvironment, lights: () => readonly BakeLight[], dt: number): void {
    // Runs every frame: compare numbers in place rather than building key strings.
    const key = this.key;
    writeEnvironmentKey(key, env);
    const live = this.live;
    live.clear();
    let budget = BAKES_PER_FRAME;
    let bakeLights: readonly BakeLight[] | null = null;
    const getLights = () => bakeLights ??= lights();
    for (const [placeable, model] of placeables) {
      live.add(placeable);
      let state = this.states.get(placeable);
      if (state && state.model !== model) {
        this.release(state);
        state = undefined;
      }
      if (!state) {
        state = { model, baked: [], bakedKey: null, idle: 0, poseFrozen: false, tracking: false, animState: undefined };
        this.states.set(placeable, state);
      }
      writePlacementKey(key, model.matrixWorld);
      // Active while an open/close clip plays (the state keeps its value after the clip ends) or when the state changes.
      const anim = placeable.animStateInfo?.currentAnimState;
      const changed = state.animState !== undefined && anim !== state.animState;
      state.animState = anim;
      const transitioning = changed || ((anim === ModulePlaceableAnimState.OPEN_CLOSE || anim === ModulePlaceableAnimState.CLOSE_OPEN) && clipPlaying(model));
      if (!sameBakeKey(state.bakedKey, key)) {
        if (budget <= 0) continue;
        budget--;
        this.bake(state, env, getLights(), false);
        (state.bakedKey ??= new Float64Array(BAKE_KEY_LENGTH)).set(key);
        state.idle = 0;
        state.tracking = true;
        continue;
      }
      if (transitioning) {
        state.idle = 0;
        state.tracking = true;
        if (state.poseFrozen) this.thaw(state);
        continue;
      }
      if (!state.tracking || state.poseFrozen) continue;
      state.idle += dt;
      if (state.idle < IDLE_REBAKE_SECONDS || budget <= 0) continue;
      budget--;
      this.bake(state, env, getLights(), true);
      state.idle = 0;
      state.tracking = false;
    }
    for (const [placeable, state] of this.states) {
      if (live.has(placeable)) continue;
      this.release(state);
      this.states.delete(placeable);
    }
  }

  /** Forget every bake (area change). */
  clear(): void {
    for (const state of this.states.values()) this.release(state);
    this.states.clear();
  }

  /** Whether a placeable's model has a runtime bake, and whether its pose is frozen into it. */
  stateOf(placeable: object): { baked: number; poseFrozen: boolean } | null {
    const state = this.states.get(placeable);
    return state ? { baked: state.baked.length, poseFrozen: state.poseFrozen } : null;
  }

  private bake(state: PlaceableState, env: BakeEnvironment, lights: readonly BakeLight[], freezePose: boolean): void {
    this.release(state);
    const model = state.model;
    model.updateMatrixWorld(true);
    const extent = modelExtent(model);
    const dynamic = new Set<Mesh>();
    for (const skin of model.skins) dynamic.add(skin.mesh);
    for (const dangly of model.danglies) dynamic.add(dangly.mesh);
    const animated = this.animatedOf(model);
    for (const mesh of model.meshes) {
      if (dynamic.has(mesh)) continue;
      const isAnimated = animated.has(mesh);
      if (isAnimated && !freezePose) continue;
      const material = mesh.material;
      if (!material.defines.USE_LIGHTING || (material.defines.USE_LIGHTMAP && !runtimeLightmapped.has(material))) continue;
      const texture = this.bakeMesh(mesh, extent, env, lights);
      if (texture) state.baked.push({ mesh, texture, animated: isAnimated });
    }
    state.poseFrozen = freezePose;
  }

  private bakeMesh(mesh: Mesh, extent: number, env: BakeEnvironment, lights: readonly BakeLight[]): Texture | null {
    const geometry = mesh.geometry;
    const position = geometry.getAttribute('position');
    if (!position || !(position.array instanceof Float32Array) || (position.stride ?? 0) !== STRIDE) return null;
    // One chart per triangle needs unshared corners: expand the index once.
    if (geometry.index) {
      const index = geometry.index, src = position.array;
      const vertices = new Float32Array(index.length * FLOATS);
      for (let i = 0; i < index.length; i++) vertices.set(src.subarray(index[i] * FLOATS, index[i] * FLOATS + FLOATS), i * FLOATS);
      geometry.setAttribute('position', vertices, 3, { stride: STRIDE, offset: 0 });
      geometry.setAttribute('normal', vertices, 3, { stride: STRIDE, offset: 12 });
      geometry.setAttribute('uv', vertices, 2, { stride: STRIDE, offset: 24 });
      geometry.setAttribute('uv1', vertices, 2, { stride: STRIDE, offset: 32 });
      const directions = BUMP_FRAME_ATTRIBUTES.map((name) => geometry.getAttribute(name)).filter((a) => !!a);
      if (directions.length === BUMP_FRAME_ATTRIBUTES.length) {
        const from = directions[0].array, floats = directions[0].stride! / 4;
        const expanded = new Float32Array(index.length * floats);
        for (let i = 0; i < index.length; i++) expanded.set(from.subarray(index[i] * floats, (index[i] + 1) * floats), i * floats);
        BUMP_FRAME_ATTRIBUTES.forEach((name, i) => geometry.setAttribute(name, expanded, 3, { stride: directions[i].stride, offset: directions[i].offset }));
      }
      geometry.setIndex(null);
    }
    const vertices = geometry.getAttribute('position')!.array as Float32Array;
    // The shadow caps stay at the end, unbaked (no surface shows them).
    const count = Math.floor(vertices.length / FLOATS) - geometry.shadowCapCount;
    const triangles = Math.floor(count / 3);
    if (!triangles) return null;
    const resolution = bakeResolution(extent, triangles);
    const uv = chartUVs(triangles, resolution);
    for (let i = 0; i < triangles * 3; i++) {
      vertices[i * FLOATS + 8] = uv[i * 2];
      vertices[i * FLOATS + 9] = uv[i * 2 + 1];
    }
    geometry.markDataChanged();
    mesh.updateWorldMatrix(true, false);
    const world = mesh.matrixWorld;
    _normalMatrix.getNormalMatrix(world);
    const positions = new Float32Array(triangles * 9);
    const normals = new Float32Array(triangles * 9);
    for (let i = 0; i < triangles * 3; i++) {
      const o = i * FLOATS;
      _p.set(vertices[o], vertices[o + 1], vertices[o + 2]).applyMatrix4(world);
      _n.set(vertices[o + 3], vertices[o + 4], vertices[o + 5]).applyMatrix3(_normalMatrix).normalize();
      positions.set([_p.x, _p.y, _p.z], i * 3);
      normals.set([_n.x, _n.y, _n.z], i * 3);
    }
    const irradiance = rasterizeIrradiance(positions, normals, uv, resolution, env, lights);
    const half = new Uint16Array(irradiance.length);
    for (let i = 0; i < irradiance.length; i++) half[i] = toHalf(irradiance[i]);
    const texture = new Texture(this.device, {
      label: `placeable-lightmap:${mesh.name}`,
      size: [resolution, resolution, 1],
      format: 'rgba16float',
      usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST,
    });
    this.device.queue.writeTexture({ texture: texture.handle }, half, { bytesPerRow: resolution * 8 }, [resolution, resolution, 1]);
    const material = mesh.material;
    material.setTexture('lightmap', { texture, dimension: '2d-array', sampler: LIGHTMAP_SAMPLER });
    material.defines.USE_LIGHTMAP = true;
    material.defines.USE_LIGHTMAP_LIGHTING = true;
    runtimeLightmapped.add(material);
    material.params[0] = 0;
    material.markStateChanged();
    material.markDataChanged();
    return texture;
  }

  /** Back to dynamic lighting for the animated parts frozen into the bake. */
  private thaw(state: PlaceableState): void {
    state.baked = state.baked.filter((entry) => {
      if (!entry.animated) return true;
      unbind(entry);
      return false;
    });
    state.poseFrozen = false;
  }

  private release(state: PlaceableState): void {
    for (const entry of state.baked) unbind(entry);
    state.baked = [];
    state.poseFrozen = false;
  }

  /** Meshes under nodes that any animation moves, rotates or scales over more than one frame. */
  private animatedOf(model: GpuOdysseyModel): Set<Mesh> {
    let meshes = this.animatedMeshes.get(model);
    if (meshes) return meshes;
    meshes = new Set();
    const transforms = [OdysseyModelControllerType.Position, OdysseyModelControllerType.Orientation, OdysseyModelControllerType.Scale];
    const roots = new Set<Node>();
    for (const animation of model.animations) {
      for (const node of animation.nodes ?? []) {
        const controllers = node.controllers;
        if (!controllers) continue;
        if (!transforms.some((type) => ((controllers.get(type)?.frameCount ?? 0) | 0) > 1)) continue;
        const runtime = (typeof node.nodeNumber === 'number' ? model.nodesById[node.nodeNumber] : undefined)
          ?? model.nodes.get((node.name ?? '').toLowerCase());
        if (runtime) roots.add(runtime);
      }
    }
    for (const root of roots) root.traverse((child) => { if ((child as Mesh).isMesh) meshes!.add(child as Mesh); });
    this.animatedMeshes.set(model, meshes);
    return meshes;
  }
}

/** Whether the model's base clip is still playing (a looping clip always is). */
function clipPlaying(model: GpuOdysseyModel): boolean {
  const run = model.animationManager.getActiveBaseRun();
  if (!run?.animation) return false;
  return !!run.state.loop || run.state.elapsed < (run.animation.length ?? 0);
}

function unbind(entry: BakedMesh): void {
  const material = entry.mesh.material;
  material.setTexture('lightmap', null);
  delete material.defines.USE_LIGHTMAP;
  delete material.defines.USE_LIGHTMAP_LIGHTING;
  runtimeLightmapped.delete(material);
  material.markStateChanged();
  material.markDataChanged();
  entry.texture.handle.destroy();
}

/** Largest extent of a model's meshes in world space. */
function modelExtent(model: GpuOdysseyModel): number {
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  const v = new Vector3();
  for (const mesh of model.meshes) {
    mesh.updateWorldMatrix(true, false);
    const world = mesh.matrixWorld;
    mesh.geometry.forEachPosition((p) => {
      v.copy(p).applyMatrix4(world);
      minX = Math.min(minX, v.x); minY = Math.min(minY, v.y); minZ = Math.min(minZ, v.z);
      maxX = Math.max(maxX, v.x); maxY = Math.max(maxY, v.y); maxZ = Math.max(maxZ, v.z);
    });
  }
  return Number.isFinite(minX) ? Math.max(maxX - minX, maxY - minY, maxZ - minZ) : 0.25;
}

/**
 * A bake is keyed by the lighting (ambient, sun colour and direction) and the
 * placeable's placement (its yaw columns and position), each rounded to
 * thousandths so float noise doesn't force a rebake.
 */
const BAKE_KEY_LENGTH = 16;
const quantize = (x: number): number => Math.round(x * 1000);

function writeEnvironmentKey(out: Float64Array, env: BakeEnvironment): void {
  const { ambient: a, sunColor: s, sunDirection: d } = env;
  out[0] = quantize(a.r); out[1] = quantize(a.g); out[2] = quantize(a.b);
  out[3] = quantize(s.r); out[4] = quantize(s.g); out[5] = quantize(s.b);
  out[6] = quantize(d.x); out[7] = quantize(d.y); out[8] = quantize(d.z);
}

function writePlacementKey(out: Float64Array, m: Matrix4): void {
  const e = m.elements;
  out[9] = quantize(e[0]); out[10] = quantize(e[1]); out[11] = quantize(e[4]); out[12] = quantize(e[5]);
  out[13] = quantize(e[12]); out[14] = quantize(e[13]); out[15] = quantize(e[14]);
}

function sameBakeKey(baked: Float64Array | null, key: Float64Array): boolean {
  if (!baked) return false;
  for (let i = 0; i < BAKE_KEY_LENGTH; i++) if (baked[i] !== key[i]) return false;
  return true;
}

/** Static (type 0) lights that only static geometry would otherwise get, as bake lights. */
export function staticBakeLights(lights: Iterable<GpuOdysseyLight>, out: BakeLight[] = []): BakeLight[] {
  for (const light of lights) {
    if (light.isDynamic || light.affectsDynamicObjects || !(light.radius > 0)) continue;
    const position = new Vector3();
    light.getWorldPosition(position);
    const k = light.multiplier;
    out.push({ position, radius: light.radius, color: new Color(light.color.r * k, light.color.g * k, light.color.b * k), ambient: light.isAmbient });
  }
  return out;
}
