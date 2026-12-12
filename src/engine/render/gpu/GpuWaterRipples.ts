import { Mesh, type Node } from "@gpu";

/**
 * Water ripples (the Water Ripples option, with Enhanced Water): rings that
 * spread over the water from characters standing or walking in it, at its
 * edge or wading, plus faint rings here and there on still water near the
 * camera, like drips or fish rising. The rings are kept in a small ring
 * buffer the water shader reads (frame group binding 11); each is a centre on
 * the water, the shader time it started and a strength.
 */

/** Rings the shader reads at once; a new ring replaces the oldest. */
export const WATER_RIPPLE_CAPACITY = 32;
/**
 * Floats in the ripple buffer: a header vec4 (x = ring count; yzw = the
 * shore map's origin and cells per world unit, zero when there is none),
 * then two vec4s a ring.
 */
export const WATER_RIPPLE_FLOATS = 4 + WATER_RIPPLE_CAPACITY * 8;
/** Seconds a ring lasts (the shader fades it out over this). */
export const WATER_RIPPLE_LIFE = 3;

/** A character is in the water when its surface is at most this far below the feet... */
const WATER_BELOW_FEET = 0.25;
/** ...or at most this far above them (deeper, it is under water). */
const WATER_ABOVE_FEET = 1.6;
/** Seconds between rings from a character walking in water, and standing in it. */
const WALK_INTERVAL = 0.4;
const IDLE_INTERVAL = 2.2;
/** Faster than this (world units a second) counts as walking. */
const WALK_SPEED = 0.3;
const WALK_STRENGTH = 0.5;
const IDLE_STRENGTH = 0.15;
/** Characters further than this from the camera make no rings. */
const CHARACTER_RANGE = 40;
/** Ambient rings a second, within this range of the camera. */
const AMBIENT_RATE = 1.5;
const AMBIENT_RANGE = 20;
const AMBIENT_STRENGTH = [0.08, 0.22] as const;
/** Tries at a random spot for an ambient ring before waiting for the next. */
const AMBIENT_TRIES = 4;

interface WaterTriangles {
  /** World-space triangles, nine floats each. */
  triangles: Float32Array;
  minX: number; minY: number; maxX: number; maxY: number;
}

/** The water meshes of the area's rooms, for the height of the water at a point. */
export class WaterSurfaces {
  private readonly surfaces: WaterTriangles[] = [];
  /** The rooms' solid surfaces (opaque, not water), for the shore map. */
  readonly ground: Float32Array[] = [];

  /** Goes up whenever the surfaces change (the shore map is rebuilt from them). */
  revision = 0;

  get count(): number { return this.surfaces.length; }

  /** Every surface's world-space triangles, nine floats each. */
  get triangles(): Float32Array[] { return this.surfaces.map((surface) => surface.triangles); }

  /** Collect a built room's visible water meshes (every water material), and its solid surfaces. */
  addRoom(group: Node): void {
    group.updateMatrixWorld(true);
    group.traverse((node) => {
      if (!(node instanceof Mesh) || !node.visible) return;
      const material = node.material;
      if (!material.defines.USE_WATER) {
        if (!material.transparent && !(material.alphaTest > 0) && node.topology === 'triangle-list') {
          const triangles = worldTriangles(node);
          if (triangles.length) { this.ground.push(triangles); this.revision++; }
        }
        return;
      }
      const triangles = worldTriangles(node);
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (let i = 0; i < triangles.length; i += 3) {
        const x = triangles[i], y = triangles[i + 1];
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
      if (triangles.length) {
        this.surfaces.push({ triangles, minX, minY, maxX, maxY });
        this.revision++;
      }
    });
  }

  /** Add a surface from world-space triangles (tests). */
  addTriangles(triangles: Float32Array): void {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < triangles.length; i += 3) {
      minX = Math.min(minX, triangles[i]); maxX = Math.max(maxX, triangles[i]);
      minY = Math.min(minY, triangles[i + 1]); maxY = Math.max(maxY, triangles[i + 1]);
    }
    this.surfaces.push({ triangles, minX, minY, maxX, maxY });
    this.revision++;
  }

  clear(): void {
    this.surfaces.length = 0;
    this.ground.length = 0;
    this.revision++;
  }

  /**
   * The height of the water over (x, y) nearest `near` within [low, high],
   * or null when there is none.
   */
  heightAt(x: number, y: number, low: number, high: number, near: number): number | null {
    let best: number | null = null;
    for (const surface of this.surfaces) {
      if (x < surface.minX || x > surface.maxX || y < surface.minY || y > surface.maxY) continue;
      const t = surface.triangles;
      for (let i = 0; i < t.length; i += 9) {
        const z = triangleHeight(t, i, x, y);
        if (z === null || z < low || z > high) continue;
        if (best === null || Math.abs(z - near) < Math.abs(best - near)) best = z;
      }
    }
    return best;
  }
}

/** A mesh's triangles in world space, nine floats each. */
function worldTriangles(node: Mesh): Float32Array {
  const geometry = node.geometry;
  const position = geometry.getAttribute('position');
  if (!position) return new Float32Array(0);
  const p = position.array;
  // Positions may be interleaved with the other vertex data.
  const stride = position.stride ? position.stride / 4 : position.itemSize;
  const offset = (position.offset ?? 0) / 4;
  const index = geometry.index;
  const count = index ? index.length : Math.floor((p.length - offset) / stride);
  const e = node.matrixWorld.elements;
  const triangles = new Float32Array(Math.floor(count / 3) * 9);
  for (let i = 0; i + 2 < count; i += 3) {
    for (let corner = 0; corner < 3; corner++) {
      const v = (index ? index[i + corner] : i + corner) * stride + offset;
      const x = p[v], y = p[v + 1], z = p[v + 2];
      const o = i * 3 + corner * 3;
      triangles[o] = e[0] * x + e[4] * y + e[8] * z + e[12];
      triangles[o + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      triangles[o + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    }
  }
  return triangles;
}

/** The height of triangle `i` of `t` over (x, y), or null when (x, y) is outside it. */
function triangleHeight(t: Float32Array, i: number, x: number, y: number): number | null {
  const ax = t[i], ay = t[i + 1], bx = t[i + 3], by = t[i + 4], cx = t[i + 6], cy = t[i + 7];
  const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
  if (Math.abs(d) < 1e-9) return null;
  const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d;
  const v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
  const w = 1 - u - v;
  const eps = -1e-5;
  if (u < eps || v < eps || w < eps) return null;
  return u * t[i + 2] + v * t[i + 5] + w * t[i + 8];
}

export interface RippleSource {
  /** Feet position. */
  position: { x: number; y: number; z: number };
}

export interface WaterRippleFrame {
  time: number;
  delta: number;
  camera: { x: number; y: number; z: number };
  sources: Iterable<RippleSource>;
  /** True when ground hides the water at (x, y, z) (an ambient ring there would not show). */
  covered?: (x: number, y: number, z: number) => boolean;
}

interface SourceState { x: number; y: number; z: number; time: number; lastRing: number; }

/** The rings on the water and the characters and ambient spots that make them. */
export class WaterRipples {
  /** The ripple buffer as the shader reads it. */
  readonly data = new Float32Array(WATER_RIPPLE_FLOATS);
  private next = 0;
  private count = 0;
  private ambientDue = 0;
  private shore: readonly [number, number, number] = [0, 0, 0];
  private readonly states = new WeakMap<object, SourceState>();

  constructor(readonly surfaces: WaterSurfaces, private readonly random: () => number = Math.random) {}

  /** Start a ring at (x, y) on the water at height z. */
  emit(x: number, y: number, z: number, time: number, strength: number): void {
    const o = 4 + this.next * 8;
    const d = this.data;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = time;
    d[o + 4] = strength; d[o + 5] = 0; d[o + 6] = 0; d[o + 7] = 0;
    this.next = (this.next + 1) % WATER_RIPPLE_CAPACITY;
    this.count = Math.min(this.count + 1, WATER_RIPPLE_CAPACITY);
    d[0] = this.count;
  }

  /**
   * Where the shore map lies: its corner and cells per world unit (0 when
   * there is no map, so the foam goes by depth alone).
   */
  setShore(minX: number, minY: number, cellsPerUnit: number): void {
    this.shore = [minX, minY, cellsPerUnit];
    this.data[1] = minX; this.data[2] = minY; this.data[3] = cellsPerUnit;
  }

  /** Drop every ring (area change, option off); the shore map stays. */
  clear(): void {
    this.data.fill(0);
    this.data[1] = this.shore[0]; this.data[2] = this.shore[1]; this.data[3] = this.shore[2];
    this.next = 0;
    this.count = 0;
    this.ambientDue = 0;
  }

  /** Rings started this frame by characters in the water and the ambient spots. */
  update(frame: WaterRippleFrame): void {
    if (!this.surfaces.count) return;
    const { time, camera } = frame;
    for (const source of frame.sources) {
      const p = source.position;
      if (Math.hypot(p.x - camera.x, p.y - camera.y) > CHARACTER_RANGE) continue;
      let state = this.states.get(source);
      if (!state) {
        state = { x: p.x, y: p.y, z: p.z, time, lastRing: -Infinity };
        this.states.set(source, state);
      }
      const dt = time - state.time;
      const speed = dt > 0 ? Math.hypot(p.x - state.x, p.y - state.y) / dt : 0;
      state.x = p.x; state.y = p.y; state.z = p.z; state.time = time;
      const water = this.surfaces.heightAt(p.x, p.y, p.z - WATER_BELOW_FEET, p.z + WATER_ABOVE_FEET, p.z);
      if (water === null) continue;
      const walking = speed > WALK_SPEED;
      if (time - state.lastRing < (walking ? WALK_INTERVAL : IDLE_INTERVAL)) continue;
      state.lastRing = time;
      this.emit(p.x, p.y, water, time, walking ? WALK_STRENGTH : IDLE_STRENGTH);
    }

    this.ambientDue += frame.delta * AMBIENT_RATE;
    while (this.ambientDue >= 1) {
      this.ambientDue -= 1;
      for (let attempt = 0; attempt < AMBIENT_TRIES; attempt++) {
        const angle = this.random() * Math.PI * 2;
        const radius = Math.sqrt(this.random()) * AMBIENT_RANGE;
        const x = camera.x + Math.cos(angle) * radius;
        const y = camera.y + Math.sin(angle) * radius;
        const z = this.surfaces.heightAt(x, y, -Infinity, camera.z, camera.z);
        if (z === null || frame.covered?.(x, y, z)) continue;
        const [low, high] = AMBIENT_STRENGTH;
        this.emit(x, y, z, time, low + (high - low) * this.random());
        break;
      }
    }
  }
}
