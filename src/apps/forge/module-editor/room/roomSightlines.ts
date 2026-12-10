/**
 * Line of sight between rooms through their real geometry: from points on a
 * room's walkable floor, at standing and camera height, toward points spread
 * over another room's drawn surfaces, stopped by every room's triangles.
 *
 * Sampling is seeded, so the same rooms always give the same answer.
 *
 * @file roomSightlines.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** Triangles as a flat list: nine floats (three corners) each, in world space. */
export type TriangleSoup = Float32Array;

/** Heights above the floor that a room is looked out of: a standing player, and the camera above and behind. */
const EYE_HEIGHTS = [1.7, 3.5];
/** Points taken on each room's floor. */
const FLOOR_SAMPLES = 24;
/** Points taken on each room's drawn surfaces. */
const SURFACE_SAMPLES = 64;

/** A small bounding-volume tree over a triangle soup, for first-hit ray tests. */
class TriangleTree {
  private readonly order: Uint32Array;
  private readonly boxes: Float32Array;
  private readonly links: Int32Array;
  private nodes = 0;

  constructor(private readonly tris: TriangleSoup, private readonly owner: Int32Array){
    const count = tris.length / 9;
    this.order = new Uint32Array(count);
    for(let i = 0; i < count; i++) this.order[i] = i;
    const centre = new Float32Array(count * 3);
    for(let i = 0; i < count; i++){
      for(let k = 0; k < 3; k++) centre[i * 3 + k] = (tris[i * 9 + k] + tris[i * 9 + 3 + k] + tris[i * 9 + 6 + k]) / 3;
    }
    this.boxes = new Float32Array(Math.max(1, count * 2) * 6);
    this.links = new Int32Array(Math.max(1, count * 2) * 3);
    if(count) this.build(0, count, centre);
  }

  private build(start: number, end: number, centre: Float32Array): number {
    const id = this.nodes++;
    const tris = this.tris;
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    const cmin = [Infinity, Infinity, Infinity], cmax = [-Infinity, -Infinity, -Infinity];
    for(let i = start; i < end; i++){
      const t = this.order[i];
      for(let v = 0; v < 3; v++){
        for(let k = 0; k < 3; k++){
          const c = tris[t * 9 + v * 3 + k];
          if(c < min[k]) min[k] = c;
          if(c > max[k]) max[k] = c;
        }
      }
      for(let k = 0; k < 3; k++){
        const c = centre[t * 3 + k];
        if(c < cmin[k]) cmin[k] = c;
        if(c > cmax[k]) cmax[k] = c;
      }
    }
    this.boxes.set([min[0], min[1], min[2], max[0], max[1], max[2]], id * 6);
    if(end - start <= 4){
      this.links[id * 3] = -1;
      this.links[id * 3 + 1] = start;
      this.links[id * 3 + 2] = end - start;
      return id;
    }
    let axis = 0;
    for(let k = 1; k < 3; k++) if(cmax[k] - cmin[k] > cmax[axis] - cmin[axis]) axis = k;
    const middle = (cmin[axis] + cmax[axis]) / 2;
    let i = start, j = end - 1;
    while(i <= j){
      if(centre[this.order[i] * 3 + axis] < middle){
        i++;
      }else{
        const swap = this.order[i];
        this.order[i] = this.order[j];
        this.order[j] = swap;
        j--;
      }
    }
    if(i === start || i === end) i = (start + end) >> 1;
    const left = this.build(start, i, centre);
    const right = this.build(i, end, centre);
    this.links[id * 3] = left;
    this.links[id * 3 + 1] = right;
    this.links[id * 3 + 2] = 0;
    return id;
  }

  /** The owner of the nearest triangle the ray meets before `maxT`, or -1 for none. */
  first(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number): number {
    if(!this.nodes) return -1;
    const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
    const T = this.tris, B = this.boxes, L = this.links;
    let best = maxT, owner = -1;
    const stack = [0];
    while(stack.length){
      const id = stack.pop()!;
      const b = id * 6;
      let t1 = (B[b] - ox) * ix, t2 = (B[b + 3] - ox) * ix;
      let near = Math.min(t1, t2), far = Math.max(t1, t2);
      t1 = (B[b + 1] - oy) * iy; t2 = (B[b + 4] - oy) * iy;
      near = Math.max(near, Math.min(t1, t2)); far = Math.min(far, Math.max(t1, t2));
      t1 = (B[b + 2] - oz) * iz; t2 = (B[b + 5] - oz) * iz;
      near = Math.max(near, Math.min(t1, t2)); far = Math.min(far, Math.max(t1, t2));
      if(far < Math.max(near, 0) || near > best) continue;
      if(L[id * 3] !== -1){
        stack.push(L[id * 3], L[id * 3 + 1]);
        continue;
      }
      const start = L[id * 3 + 1], count = L[id * 3 + 2];
      for(let q = start; q < start + count; q++){
        const t = this.order[q], o = t * 9;
        const e1x = T[o + 3] - T[o], e1y = T[o + 4] - T[o + 1], e1z = T[o + 5] - T[o + 2];
        const e2x = T[o + 6] - T[o], e2y = T[o + 7] - T[o + 1], e2z = T[o + 8] - T[o + 2];
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if(Math.abs(det) < 1e-12) continue;
        const inv = 1 / det;
        const sx = ox - T[o], sy = oy - T[o + 1], sz = oz - T[o + 2];
        const u = (sx * px + sy * py + sz * pz) * inv;
        if(u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
        const v = (dx * qx + dy * qy + dz * qz) * inv;
        if(v < 0 || u + v > 1) continue;
        const hit = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if(hit > 1e-4 && hit < best){
          best = hit;
          owner = this.owner[t];
        }
      }
    }
    return owner;
  }
}

/** A seeded generator, so sampling gives the same answer every time. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** `count` points spread over the triangles by area, each with its face normal: six floats a point. */
function samplePoints(tris: TriangleSoup, count: number, random: () => number): Float32Array {
  const triCount = tris.length / 9;
  if(!triCount) return new Float32Array(0);
  const running = new Float64Array(triCount);
  let total = 0;
  for(let i = 0; i < triCount; i++){
    const o = i * 9;
    const ax = tris[o + 3] - tris[o], ay = tris[o + 4] - tris[o + 1], az = tris[o + 5] - tris[o + 2];
    const bx = tris[o + 6] - tris[o], by = tris[o + 7] - tris[o + 1], bz = tris[o + 8] - tris[o + 2];
    total += Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx) / 2;
    running[i] = total;
  }
  if(total <= 0) return new Float32Array(0);
  const out = new Float32Array(count * 6);
  for(let k = 0; k < count; k++){
    const pick = random() * total;
    let lo = 0, hi = triCount - 1;
    while(lo < hi){
      const mid = (lo + hi) >> 1;
      if(running[mid] < pick) lo = mid + 1; else hi = mid;
    }
    const o = lo * 9;
    let u = random(), v = random();
    if(u + v > 1){ u = 1 - u; v = 1 - v; }
    for(let c = 0; c < 3; c++){
      out[k * 6 + c] = tris[o + c] + u * (tris[o + 3 + c] - tris[o + c]) + v * (tris[o + 6 + c] - tris[o + c]);
    }
    const ax = tris[o + 3] - tris[o], ay = tris[o + 4] - tris[o + 1], az = tris[o + 5] - tris[o + 2];
    const bx = tris[o + 6] - tris[o], by = tris[o + 7] - tris[o + 1], bz = tris[o + 8] - tris[o + 2];
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const length = Math.hypot(nx, ny, nz) || 1;
    out[k * 6 + 3] = nx / length;
    out[k * 6 + 4] = ny / length;
    out[k * 6 + 5] = nz / length;
  }
  return out;
}

export interface SightRoom {
  /** The room's drawn triangles, world space. */
  geometry?: TriangleSoup;
  /** The room's walkable floor triangles, world space. */
  floor?: TriangleSoup;
}

/**
 * Answers "does a line of sight join these two rooms" one pair at a time,
 * looking out of whichever of the two has a floor to stand on.
 */
export class RoomSightlines {
  private readonly tree: TriangleTree;
  private readonly views: Float32Array[];
  private readonly targets: Float32Array[];
  private readonly cache = new Map<number, boolean>();

  constructor(private readonly rooms: SightRoom[], seed = 1){
    let total = 0;
    for(const room of rooms) total += room.geometry?.length ?? 0;
    const tris = new Float32Array(total);
    const owner = new Int32Array(total / 9);
    let offset = 0;
    rooms.forEach((room, index) => {
      if(!room.geometry?.length) return;
      tris.set(room.geometry, offset);
      owner.fill(index, offset / 9, (offset + room.geometry.length) / 9);
      offset += room.geometry.length;
    });
    this.tree = new TriangleTree(tris, owner);
    const random = seeded(seed);
    this.targets = rooms.map((room) => samplePoints(room.geometry ?? new Float32Array(0), SURFACE_SAMPLES, random));
    this.views = rooms.map((room) => {
      const floor = samplePoints(room.floor ?? new Float32Array(0), FLOOR_SAMPLES, random);
      const out = new Float32Array((floor.length / 6) * EYE_HEIGHTS.length * 3);
      let o = 0;
      for(let k = 0; k < floor.length; k += 6){
        for(const height of EYE_HEIGHTS){
          out[o++] = floor[k];
          out[o++] = floor[k + 1];
          out[o++] = floor[k + 2] + height;
        }
      }
      return out;
    });
  }

  /** Whether some point a room can be looked out of sees some part of the other, either way round. */
  seesEither(a: number, b: number): boolean {
    const key = a < b ? a * 65536 + b : b * 65536 + a;
    let seen = this.cache.get(key);
    if(seen === undefined){
      seen = this.sees(a, b) || this.sees(b, a);
      this.cache.set(key, seen);
    }
    return seen;
  }

  /** Whether some floor point of `from` (at eye or camera height) sees some part of `to`. */
  private sees(from: number, to: number): boolean {
    const views = this.views[from], targets = this.targets[to];
    for(let a = 0; a < views.length; a += 3){
      const ox = views[a], oy = views[a + 1], oz = views[a + 2];
      for(let b = 0; b < targets.length; b += 6){
        // Just off the surface: whichever side faces this way, the surface itself is the first thing met.
        const tx = targets[b] + targets[b + 3] * 0.01;
        const ty = targets[b + 1] + targets[b + 4] * 0.01;
        const tz = targets[b + 2] + targets[b + 5] * 0.01;
        let dx = tx - ox, dy = ty - oy, dz = tz - oz;
        const length = Math.hypot(dx, dy, dz);
        if(length < 1e-3) continue;
        dx /= length; dy /= length; dz /= length;
        const owner = this.tree.first(ox, oy, oz, dx, dy, dz, length + 0.05);
        if(owner === to) return true;
        if(owner === -1 && this.tree.first(ox, oy, oz, dx, dy, dz, length - 0.02) === -1) return true;
      }
    }
    return false;
  }
}

/** A triangle soup's bounds: min x, y, z then max x, y, z; null when it has none. */
export function soupBounds(tris: TriangleSoup | undefined): number[] | null {
  if(!tris?.length) return null;
  const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for(let i = 0; i < tris.length; i += 3){
    for(let c = 0; c < 3; c++){
      const v = tris[i + c];
      if(v < b[c]) b[c] = v;
      if(v > b[c + 3]) b[c + 3] = v;
    }
  }
  return b;
}

/** How far apart two bounds are (0 when they touch or overlap); Infinity when either is missing. */
export function boundsGap(a: number[] | null, b: number[] | null): number {
  if(!a || !b) return Infinity;
  let sum = 0;
  for(let c = 0; c < 3; c++){
    const d = Math.max(0, a[c] - b[c + 3], b[c] - a[c + 3]);
    sum += d * d;
  }
  return Math.sqrt(sum);
}
