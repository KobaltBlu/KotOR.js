/**
 * The shore map for Shoreline Foam: a grid over an area's water giving, at
 * each point, how far it is across the water to the nearest shore and how
 * much open water lies around it (about half the width of a stream or
 * channel there). Foam by depth alone covers a shallow stream from bank to
 * bank; with the map the foam follows the water's edge, and lines lap in
 * only where the water is wide enough for them.
 *
 * It also keeps the depth of the river bed under each point, so foam around
 * things standing in the water appears only where something rises above the
 * bed, not wherever a stream is shallow, and how fast the water flows there,
 * so froth gathers only where still water lets it.
 *
 * Shore is wherever there is no water, walls stand in it, or the rooms'
 * solid surfaces rise just out of it (banks slope on into the water past the end of the walkmesh;
 * higher surfaces, like ceilings and overhangs, do not count). The walkmesh
 * is shore only where no surface shows what lies there, and only just above
 * the water: it is rougher than what is drawn, may pass over a stream the
 * player wades, and high over the water is a deck or bridge.
 */

/** Grid cells at most (the cell grows on very large waters to stay under this). */
export const SHORE_MAX_CELLS = 512 * 512;
/** Smallest cell, in world units. */
export const SHORE_MIN_CELL = 0.25;
/** World units around a point searched for its open water. */
export const SHORE_OPEN_RADIUS = 4;
/** The map reaches this far past the water, so its edges are shore. */
const SHORE_MARGIN = 1;
/**
 * The map covers only the water within this far of the walkmesh: an ocean
 * around a city would otherwise spread the cells too thin for its pools.
 * Water beyond the map is open water.
 */
export const SHORE_FOCUS = 40;
/** Ground this far above the water counts as rising out of it... */
const SHORE_GROUND_ABOVE = 0.05;
/** ...and a room surface up to this far above (higher is a ceiling or overhang). */
const SHORE_SURFACE_ABOVE = 1.5;
/** A surface this far under the water still shows what lies there (deeper is a backdrop). */
const SHORE_SURFACE_BELOW = 3;
/** Water this close behind a wall (world units) gets no foam from it. */
const SHORE_BEHIND_WALL = 2;
/** Bed depth where nothing lies under the water. */
export const SHORE_NO_BED = 10;
/** A stream's flow reaches this far (world units) onto its banks, so the foam at the very edge knows it. */
const SHORE_FLOW_REACH = 1;

export interface ShoreMap {
  minX: number;
  minY: number;
  /** World units per cell. */
  cell: number;
  width: number;
  height: number;
  /**
   * Four floats a cell, row by row: distance to the shore, open water around
   * it and depth of the bed under it (world units), then how fast the water
   * flows there (world units a second).
   */
  data: Float32Array;
}

interface Bounds { minX: number; minY: number; maxX: number; maxY: number }

/**
 * Call `visit` with the cell and the triangle's height there for every cell
 * whose centre falls in a triangle of `triangles` (world xyz, nine floats each).
 */
function rasterize(
  triangles: Float32Array, map: { minX: number; minY: number; cell: number; width: number; height: number },
  visit: (at: number, z: number) => void,
): void {
  const { minX, minY, cell, width, height } = map;
  for (let i = 0; i + 8 < triangles.length; i += 9) {
    const ax = triangles[i], ay = triangles[i + 1], az = triangles[i + 2];
    const bx = triangles[i + 3], by = triangles[i + 4], bz = triangles[i + 5];
    const cx = triangles[i + 6], cy = triangles[i + 7], cz = triangles[i + 8];
    const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(d) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - minX) / cell - 0.5));
    const x1 = Math.min(width - 1, Math.ceil((Math.max(ax, bx, cx) - minX) / cell - 0.5));
    const y0 = Math.max(0, Math.floor((Math.min(ay, by, cy) - minY) / cell - 0.5));
    const y1 = Math.min(height - 1, Math.ceil((Math.max(ay, by, cy) - minY) / cell - 0.5));
    for (let y = y0; y <= y1; y++) {
      const py = minY + (y + 0.5) * cell;
      for (let x = x0; x <= x1; x++) {
        const px = minX + (x + 0.5) * cell;
        const u = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / d;
        const v = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / d;
        const w = 1 - u - v;
        if (u < -1e-5 || v < -1e-5 || w < -1e-5) continue;
        visit(y * width + x, u * az + v * bz + w * cz);
      }
    }
  }
}

/**
 * Call `visit` with each cell along the waterline of the walls of
 * `triangles`: those standing (near) upright, which cover no cells from
 * above. The waterline is where a wall crosses the plane of the water at
 * its middle (`waterZ` gives the water at a cell, NaN for none), so a long
 * strut deep under the water marks only where it comes out. `side` is
 * called with each cell up to `reach` world units in front of (1) and
 * behind (-1) the waterline, the way the wall faces.
 */
function walls(
  triangles: Float32Array, map: { minX: number; minY: number; cell: number; width: number; height: number },
  waterZ: Float32Array, visit: (at: number) => void, reach: number, side: (at: number, facing: number) => void,
): void {
  const { minX, minY, cell, width, height } = map;
  const step = cell * 0.5;
  const cellAt = (x: number, y: number) => {
    const cx = Math.floor((x - minX) / cell), cy = Math.floor((y - minY) / cell);
    return cx >= 0 && cy >= 0 && cx < width && cy < height ? cy * width + cx : -1;
  };
  const p = [0, 0, 0, 0];
  for (let i = 0; i + 8 < triangles.length; i += 9) {
    const ax = triangles[i], ay = triangles[i + 1], az = triangles[i + 2];
    const bx = triangles[i + 3], by = triangles[i + 4], bz = triangles[i + 5];
    const cx = triangles[i + 6], cy = triangles[i + 7], cz = triangles[i + 8];
    // Upright: its shadow from above is thin next to its size.
    const area = Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay));
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz;
    const full = Math.hypot(nx, ny, area);
    if (full < 1e-9 || area > full * 0.3) continue;
    const middle = cellAt((ax + bx + cx) / 3, (ay + by + cy) / 3);
    if (middle < 0 || Number.isNaN(waterZ[middle])) continue;
    const level = waterZ[middle] + SHORE_GROUND_ABOVE;
    // Where the edges cross the level: none, or two points.
    let n = 0;
    const cross = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
      if ((z0 < level) === (z1 < level) || n > 2) return;
      const t = (level - z0) / (z1 - z0);
      p[n++] = x0 + (x1 - x0) * t; p[n++] = y0 + (y1 - y0) * t;
    };
    cross(ax, ay, az, bx, by, bz);
    cross(bx, by, bz, cx, cy, cz);
    cross(cx, cy, cz, ax, ay, az);
    if (n < 4) continue;
    const length = Math.hypot(nx, ny), fx = nx / length, fy = ny / length;
    const count = Math.max(1, Math.ceil(Math.hypot(p[2] - p[0], p[3] - p[1]) / step));
    const out = Math.ceil(reach / step);
    for (let k = 0; k <= count; k++) {
      const t = k / count;
      const x = p[0] + (p[2] - p[0]) * t, y = p[1] + (p[3] - p[1]) * t;
      // The shore itself just in front, so none shows behind the wall.
      const at = cellAt(x + fx * cell * 0.75, y + fy * cell * 0.75);
      if (at >= 0) visit(at);
      for (let j = 1; j <= out; j++) {
        const front = cellAt(x + fx * j * step, y + fy * j * step);
        if (front >= 0) side(front, 1);
        const back = cellAt(x - fx * j * step, y - fy * j * step);
        if (back >= 0) side(back, -1);
      }
    }
  }
}

/** Far enough to stand for "no shore" while keeping the arithmetic finite. */
const FAR = 1e20;

/** Squared distance transform of one row or column (Felzenszwalb and Huttenlocher). */
function distance1d(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
  }
}

/** Distance in cells from every cell to the nearest cell where `shore` is set. */
export function shoreDistance(shore: Uint8Array, width: number, height: number): Float32Array {
  const n = Math.max(width, height);
  const f = new Float64Array(n), d = new Float64Array(n), z = new Float64Array(n + 1);
  const v = new Int32Array(n);
  const grid = new Float64Array(width * height);
  for (let i = 0; i < grid.length; i++) grid[i] = shore[i] ? 0 : FAR;
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) f[y] = grid[y * width + x];
    distance1d(f, height, d, v, z);
    for (let y = 0; y < height; y++) grid[y * width + x] = d[y];
  }
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) f[x] = grid[y * width + x];
    distance1d(f, width, d, v, z);
    for (let x = 0; x < width; x++) out[y * width + x] = Math.sqrt(Math.min(d[x], FAR));
  }
  return out;
}

/** The largest value within `radius` cells along rows then columns (a square window). */
export function maxFilter(values: Float32Array, width: number, height: number, radius: number): Float32Array {
  const pass = (src: Float32Array, count: number, length: number, stride: number, step: number): Float32Array => {
    const out = new Float32Array(src.length);
    const queue = new Int32Array(length);
    for (let line = 0; line < count; line++) {
      const base = line * stride;
      let head = 0, tail = 0;
      // A sliding window maximum: the queue holds indices of falling values.
      for (let i = 0; i < length + radius; i++) {
        if (i < length) {
          const value = src[base + i * step];
          while (tail > head && src[base + queue[tail - 1] * step] <= value) tail--;
          queue[tail++] = i;
        }
        const centre = i - radius;
        if (centre < 0) continue;
        while (queue[head] < centre - radius) head++;
        out[base + centre * step] = src[base + queue[head] * step];
      }
    }
    return out;
  };
  const rows = pass(values, height, width, width, 1);
  return pass(rows, width, height, 1, width);
}

/**
 * Build the shore map for water surfaces `water`, walkmesh `ground` and the
 * rooms' solid `surfaces` (all world-space triangles, nine floats each), or
 * null when there is no water. `flows` gives how fast each water surface
 * flows (world units a second; still when missing).
 */
export function buildShoreMap(
  water: readonly Float32Array[], ground: readonly Float32Array[], surfaces: readonly Float32Array[] = [], flows: readonly number[] = [],
): ShoreMap | null {
  const bounds: Bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const t of water) {
    for (let i = 0; i < t.length; i += 3) {
      bounds.minX = Math.min(bounds.minX, t[i]); bounds.maxX = Math.max(bounds.maxX, t[i]);
      bounds.minY = Math.min(bounds.minY, t[i + 1]); bounds.maxY = Math.max(bounds.maxY, t[i + 1]);
    }
  }
  if (!(bounds.maxX > bounds.minX && bounds.maxY > bounds.minY)) return null;
  // Only the water near where the player can go.
  const focus: Bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const t of ground) {
    for (let i = 0; i < t.length; i += 3) {
      focus.minX = Math.min(focus.minX, t[i]); focus.maxX = Math.max(focus.maxX, t[i]);
      focus.minY = Math.min(focus.minY, t[i + 1]); focus.maxY = Math.max(focus.maxY, t[i + 1]);
    }
  }
  if (focus.maxX >= focus.minX && focus.maxY >= focus.minY) {
    bounds.minX = Math.max(bounds.minX, focus.minX - SHORE_FOCUS); bounds.maxX = Math.min(bounds.maxX, focus.maxX + SHORE_FOCUS);
    bounds.minY = Math.max(bounds.minY, focus.minY - SHORE_FOCUS); bounds.maxY = Math.min(bounds.maxY, focus.maxY + SHORE_FOCUS);
    if (!(bounds.maxX > bounds.minX && bounds.maxY > bounds.minY)) return null;
  }
  const minX = bounds.minX - SHORE_MARGIN, minY = bounds.minY - SHORE_MARGIN;
  const spanX = bounds.maxX - bounds.minX + SHORE_MARGIN * 2, spanY = bounds.maxY - bounds.minY + SHORE_MARGIN * 2;
  const cell = Math.max(SHORE_MIN_CELL, Math.sqrt((spanX * spanY) / SHORE_MAX_CELLS));
  const width = Math.max(1, Math.ceil(spanX / cell)), height = Math.max(1, Math.ceil(spanY / cell));
  const grid = { minX, minY, cell, width, height };

  const waterZ = new Float32Array(width * height).fill(NaN);
  const flowAt = new Float32Array(width * height);
  water.forEach((t, k) => {
    const flow = flows[k] ?? 0;
    rasterize(t, grid, (at, z) => {
      if (!Number.isNaN(waterZ[at]) && z <= waterZ[at]) return;
      waterZ[at] = z;
      flowAt[at] = flow;
    });
  });
  const flow = maxFilter(flowAt, width, height, Math.max(1, Math.round(SHORE_FLOW_REACH / cell)));
  const shore = new Uint8Array(width * height);
  for (let i = 0; i < shore.length; i++) if (Number.isNaN(waterZ[i])) shore[i] = 1;
  // The highest ground under the water at each cell, and where a surface
  // shows what lies at the water's level.
  const bedZ = new Float32Array(width * height).fill(-Infinity);
  const seen = new Uint8Array(width * height);
  const under = (at: number, z: number) => { if (z <= waterZ[at] && z > bedZ[at]) bedZ[at] = z; };
  for (const t of surfaces) {
    rasterize(t, grid, (at, z) => {
      const above = z - waterZ[at];
      if (!(above > -SHORE_SURFACE_BELOW && above < SHORE_SURFACE_ABOVE)) return;
      seen[at] = 1;
      if (above > SHORE_GROUND_ABOVE) shore[at] = 1;
      else under(at, z);
    });
  }
  // Walls standing in the water: hulls, piers and pylons. Each is drawn from
  // one side only, so water just behind one (and before no other) sees no
  // wall there and gets no foam.
  const facing = new Uint8Array(width * height);
  for (const t of surfaces) {
    walls(t, grid, waterZ, (at) => { shore[at] = 1; seen[at] = 1; }, SHORE_BEHIND_WALL, (at, side) => { facing[at] |= side > 0 ? 1 : 2; });
  }
  for (const t of ground) {
    rasterize(t, grid, (at, z) => {
      if (seen[at]) return;
      // Walkmesh high over the water is a deck or bridge, not a bank.
      const above = z - waterZ[at];
      if (above > SHORE_GROUND_ABOVE && above < SHORE_SURFACE_ABOVE) shore[at] = 1;
      else if (above <= SHORE_GROUND_ABOVE) under(at, z);
    });
  }
  const distance = shoreDistance(shore, width, height);
  for (let i = 0; i < distance.length; i++) {
    distance[i] *= cell;
    if (facing[i] === 2 && !shore[i]) distance[i] = Math.max(distance[i], SHORE_BEHIND_WALL);
  }
  const open = maxFilter(distance, width, height, Math.max(1, Math.round(SHORE_OPEN_RADIUS / cell)));

  const data = new Float32Array(width * height * 4);
  for (let i = 0; i < distance.length; i++) {
    data[i * 4] = distance[i];
    data[i * 4 + 1] = open[i];
    data[i * 4 + 2] = Number.isFinite(bedZ[i]) ? Math.max(0, Math.min(SHORE_NO_BED, waterZ[i] - bedZ[i])) : SHORE_NO_BED;
    data[i * 4 + 3] = flow[i];
  }
  return { minX, minY, cell, width, height, data };
}
