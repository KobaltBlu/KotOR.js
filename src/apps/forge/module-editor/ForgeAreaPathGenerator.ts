/**
 * Builds an area path (.pth) from the walkable floor of its room walkmeshes.
 *
 * Creatures only need path points where a straight walk is blocked, so the
 * points go just off the corners where the floor's edge turns in towards
 * the walker (the corners a shortest route bends around). Points that can
 * see each other across the floor are linked.
 *
 * @file ForgeAreaPathGenerator.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { AreaPathPoint, ForgeAreaPath } from "./ForgeAreaPath";

/** A walkable floor triangle in area space. */
export interface PathFloorTriangle {
  a: AreaPathPoint;
  b: AreaPathPoint;
  c: AreaPathPoint;
}

export interface PathGenerationOptions {
  /** How far off a corner its point goes (metres). */
  clearance?: number;
  /** Corner points closer than this are merged (metres). */
  mergeDistance?: number;
  /** Longest link (metres). */
  maxLinkLength?: number;
  /** How close a link may pass to the floor's edge (metres). */
  linkClearance?: number;
  /** Each point keeps at most this many of its shortest links (more where needed to stay connected). */
  maxLinksPerPoint?: number;
  /** How far past a straight edge the floor must turn for a corner to count (degrees). */
  minCornerTurn?: number;
}

export interface PathGenerationResult {
  path: ForgeAreaPath;
  /** Corners found before merging and dropping unreachable ones. */
  corners: number;
}

const DEFAULTS: Required<PathGenerationOptions> = {
  clearance: 0.75,
  mergeDistance: 1.25,
  maxLinkLength: 30,
  linkClearance: 0.25,
  maxLinksPerPoint: 6,
  minCornerTurn: 20,
};

/** Vertices this close (in X and Y) are one vertex, so rooms meet at their shared edges. */
const WELD_DISTANCE = 0.05;
/** Height difference within which floor counts as the same level. */
const LEVEL_TOLERANCE = 1.5;
const CELL = 2;

interface Vertex { x: number; y: number; z: number }
interface Edge { a: number; b: number }

/** Uniform grid over X and Y holding items by their bounds. */
class Grid<T> {
  private cells = new Map<string, T[]>();
  add(item: T, minX: number, minY: number, maxX: number, maxY: number): void {
    for(let cx = Math.floor(minX / CELL); cx <= Math.floor(maxX / CELL); cx++){
      for(let cy = Math.floor(minY / CELL); cy <= Math.floor(maxY / CELL); cy++){
        const key = `${cx},${cy}`;
        let cell = this.cells.get(key);
        if(!cell) this.cells.set(key, cell = []);
        cell.push(item);
      }
    }
  }
  query(minX: number, minY: number, maxX: number, maxY: number, out: Set<T>): Set<T> {
    for(let cx = Math.floor(minX / CELL); cx <= Math.floor(maxX / CELL); cx++){
      for(let cy = Math.floor(minY / CELL); cy <= Math.floor(maxY / CELL); cy++){
        const cell = this.cells.get(`${cx},${cy}`);
        if(cell) for(const item of cell) out.add(item);
      }
    }
    return out;
  }
}

/** Distance between segments p1-p2 and q1-q2 in X and Y, with where along p it is nearest (0..1). */
function segmentDistance(p1: Vertex, p2: Vertex, q1: Vertex, q2: Vertex): { distance: number; t: number } {
  const dx = p2.x - p1.x, dy = p2.y - p1.y;
  const ex = q2.x - q1.x, ey = q2.y - q1.y;
  const denom = dx * ey - dy * ex;
  if(Math.abs(denom) > 1e-12){
    const t = ((q1.x - p1.x) * ey - (q1.y - p1.y) * ex) / denom;
    const u = ((q1.x - p1.x) * dy - (q1.y - p1.y) * dx) / denom;
    if(t >= 0 && t <= 1 && u >= 0 && u <= 1) return { distance: 0, t };
  }
  const pointToSegment = (px: number, py: number, a: Vertex, b: Vertex) => {
    const sx = b.x - a.x, sy = b.y - a.y;
    const len = sx * sx + sy * sy;
    const s = len > 0 ? Math.max(0, Math.min(1, ((px - a.x) * sx + (py - a.y) * sy) / len)) : 0;
    return { distance: Math.hypot(px - (a.x + s * sx), py - (a.y + s * sy)), s };
  };
  let best = { distance: Infinity, t: 0 };
  const a = pointToSegment(p1.x, p1.y, q1, q2);
  if(a.distance < best.distance) best = { distance: a.distance, t: 0 };
  const b = pointToSegment(p2.x, p2.y, q1, q2);
  if(b.distance < best.distance) best = { distance: b.distance, t: 1 };
  const c = pointToSegment(q1.x, q1.y, p1, p2);
  if(c.distance < best.distance) best = { distance: c.distance, t: c.s };
  const d = pointToSegment(q2.x, q2.y, p1, p2);
  if(d.distance < best.distance) best = { distance: d.distance, t: d.s };
  return best;
}

/**
 * The path for a floor made of `triangles`. Areas with no corners to walk
 * around (an open floor) get an empty path.
 */
export function generateAreaPath(triangles: PathFloorTriangle[], options: PathGenerationOptions = {}): PathGenerationResult {
  const opts = { ...DEFAULTS, ...options };

  // Weld vertices so triangles from neighbouring rooms share edges.
  const vertices: Vertex[] = [];
  const weld = new Grid<number>();
  const weldQuery = new Set<number>();
  const vertexOf = (p: AreaPathPoint): number => {
    weldQuery.clear();
    weld.query(p.x - WELD_DISTANCE, p.y - WELD_DISTANCE, p.x + WELD_DISTANCE, p.y + WELD_DISTANCE, weldQuery);
    for(const index of weldQuery){
      const v = vertices[index];
      if(Math.hypot(v.x - p.x, v.y - p.y) <= WELD_DISTANCE && Math.abs(v.z - p.z) <= 0.5) return index;
    }
    vertices.push({ x: p.x, y: p.y, z: p.z });
    weld.add(vertices.length - 1, p.x, p.y, p.x, p.y);
    return vertices.length - 1;
  };

  const tris: [number, number, number][] = [];
  for(const triangle of triangles){
    const ia = vertexOf(triangle.a), ib = vertexOf(triangle.b), ic = vertexOf(triangle.c);
    if(ia === ib || ib === ic || ia === ic) continue;
    const A = vertices[ia], B = vertices[ib], C = vertices[ic];
    const area2 = (B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x);
    if(Math.abs(area2) < 1e-6) continue;
    tris.push([ia, ib, ic]);
  }

  // Floor lookup: which triangle is under a point, and its height there.
  const triGrid = new Grid<number>();
  tris.forEach(([ia, ib, ic], index) => {
    const A = vertices[ia], B = vertices[ib], C = vertices[ic];
    triGrid.add(index, Math.min(A.x, B.x, C.x), Math.min(A.y, B.y, C.y), Math.max(A.x, B.x, C.x), Math.max(A.y, B.y, C.y));
  });
  const triQuery = new Set<number>();
  /** The floor height at (x, y) nearest `nearZ`, or null where there is no floor on that level. */
  const floorAt = (x: number, y: number, nearZ: number): number | null => {
    triQuery.clear();
    triGrid.query(x, y, x, y, triQuery);
    let best: number | null = null;
    for(const index of triQuery){
      const [ia, ib, ic] = tris[index];
      const A = vertices[ia], B = vertices[ib], C = vertices[ic];
      const det = (B.y - C.y) * (A.x - C.x) + (C.x - B.x) * (A.y - C.y);
      const l1 = ((B.y - C.y) * (x - C.x) + (C.x - B.x) * (y - C.y)) / det;
      const l2 = ((C.y - A.y) * (x - C.x) + (A.x - C.x) * (y - C.y)) / det;
      const l3 = 1 - l1 - l2;
      const eps = -1e-6;
      if(l1 < eps || l2 < eps || l3 < eps) continue;
      const z = l1 * A.z + l2 * B.z + l3 * C.z;
      if(Math.abs(z - nearZ) > LEVEL_TOLERANCE) continue;
      if(best === null || Math.abs(z - nearZ) < Math.abs(best - nearZ)) best = z;
    }
    return best;
  };

  // Edges used by one triangle only are the floor's edge.
  const edgeUse = new Map<string, { edge: Edge; count: number; third: number }>();
  for(const [ia, ib, ic] of tris){
    for(const [a, b, third] of [[ia, ib, ic], [ib, ic, ia], [ic, ia, ib]]){
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      const entry = edgeUse.get(key);
      if(entry) entry.count++;
      else edgeUse.set(key, { edge: { a, b }, count: 1, third });
    }
  }
  /**
   * Where rooms meet, one room's edge can span several of the other's, so
   * the seam's edges have no twin though there is floor across them. An edge
   * is the floor's edge only where there is no floor just past it.
   */
  const isFloorEdge = (edge: Edge, third: number): boolean => {
    const A = vertices[edge.a], B = vertices[edge.b], C = vertices[third];
    const dx = B.x - A.x, dy = B.y - A.y;
    const length = Math.hypot(dx, dy);
    if(length === 0) return false;
    let nx = -dy / length, ny = dx / length;
    // Point the normal away from the edge's own triangle.
    if(nx * (C.x - A.x) + ny * (C.y - A.y) > 0){ nx = -nx; ny = -ny; }
    for(const t of [0.25, 0.5, 0.75]){
      const z = A.z + (B.z - A.z) * t;
      if(floorAt(A.x + dx * t + nx * 0.1, A.y + dy * t + ny * 0.1, z) === null) return true;
    }
    return false;
  };
  const boundary: Edge[] = [];
  const onBoundary = new Set<number>();
  const boundaryGrid = new Grid<Edge>();
  for(const { edge, count, third } of edgeUse.values()){
    if(count !== 1 || !isFloorEdge(edge, third)) continue;
    boundary.push(edge);
    onBoundary.add(edge.a);
    onBoundary.add(edge.b);
    const A = vertices[edge.a], B = vertices[edge.b];
    boundaryGrid.add(edge, Math.min(A.x, B.x), Math.min(A.y, B.y), Math.max(A.x, B.x), Math.max(A.y, B.y));
  }
  const edgeQuery = new Set<Edge>();
  /** Distance from (x, y, z) to the nearest floor edge on its level. */
  const edgeDistance = (p: Vertex, radius: number): number => {
    edgeQuery.clear();
    boundaryGrid.query(p.x - radius, p.y - radius, p.x + radius, p.y + radius, edgeQuery);
    let best = Infinity;
    for(const edge of edgeQuery){
      const A = vertices[edge.a], B = vertices[edge.b];
      const { distance, t } = segmentDistance(A, B, p, p);
      const z = A.z + (B.z - A.z) * t;
      if(Math.abs(z - p.z) <= LEVEL_TOLERANCE) best = Math.min(best, distance);
    }
    return best;
  };

  // The floor's angle at each edge vertex, and which way the floor lies from it.
  const angleSum = new Float64Array(vertices.length);
  const inwardX = new Float64Array(vertices.length);
  const inwardY = new Float64Array(vertices.length);
  for(const tri of tris){
    for(let k = 0; k < 3; k++){
      const v = tri[k];
      if(!onBoundary.has(v)) continue;
      const P = vertices[v], Q = vertices[tri[(k + 1) % 3]], R = vertices[tri[(k + 2) % 3]];
      let ux = Q.x - P.x, uy = Q.y - P.y, wx = R.x - P.x, wy = R.y - P.y;
      const lu = Math.hypot(ux, uy), lw = Math.hypot(wx, wy);
      if(lu === 0 || lw === 0) continue;
      ux /= lu; uy /= lu; wx /= lw; wy /= lw;
      const angle = Math.acos(Math.max(-1, Math.min(1, ux * wx + uy * wy)));
      angleSum[v] += angle;
      const bx = ux + wx, by = uy + wy, lb = Math.hypot(bx, by);
      if(lb > 0){
        inwardX[v] += bx / lb * angle;
        inwardY[v] += by / lb * angle;
      }
    }
  }

  // A point off each corner the floor wraps around, where it lands on floor clear of the edge.
  const minTurn = opts.minCornerTurn * Math.PI / 180;
  const candidates: { point: Vertex; turn: number }[] = [];
  for(const v of onBoundary){
    const turn = angleSum[v] - Math.PI;
    if(turn < minTurn) continue;
    const length = Math.hypot(inwardX[v], inwardY[v]);
    if(length === 0) continue;
    const dx = inwardX[v] / length, dy = inwardY[v] / length;
    const corner = vertices[v];
    for(const scale of [1, 0.66, 0.4]){
      const offset = opts.clearance * scale;
      const x = corner.x + dx * offset, y = corner.y + dy * offset;
      const z = floorAt(x, y, corner.z);
      if(z === null) continue;
      const point = { x, y, z };
      if(edgeDistance(point, offset) < offset * 0.6) continue;
      candidates.push({ point, turn });
      break;
    }
  }
  const corners = candidates.length;

  // Merge corners close together, keeping the sharpest.
  candidates.sort((a, b) => b.turn - a.turn);
  const points: Vertex[] = [];
  const turns: number[] = [];
  const pointGrid = new Grid<number>();
  const pointQuery = new Set<number>();
  for(const { point, turn } of candidates){
    pointQuery.clear();
    const r = opts.mergeDistance;
    pointGrid.query(point.x - r, point.y - r, point.x + r, point.y + r, pointQuery);
    let near = false;
    for(const index of pointQuery){
      const other = points[index];
      if(Math.hypot(other.x - point.x, other.y - point.y) < r && Math.abs(other.z - point.z) <= LEVEL_TOLERANCE){
        near = true;
        break;
      }
    }
    if(near) continue;
    points.push(point);
    turns.push(turn);
    pointGrid.add(points.length - 1, point.x, point.y, point.x, point.y);
  }

  /** Whether a creature can walk straight from p to q: floor all the way, clear of its edge. */
  const canWalk = (p: Vertex, q: Vertex): boolean => {
    const length = Math.hypot(q.x - p.x, q.y - p.y);
    if(length > opts.maxLinkLength || length < 1e-3) return false;
    const pad = opts.linkClearance;
    edgeQuery.clear();
    boundaryGrid.query(Math.min(p.x, q.x) - pad, Math.min(p.y, q.y) - pad, Math.max(p.x, q.x) + pad, Math.max(p.y, q.y) + pad, edgeQuery);
    for(const edge of edgeQuery){
      const A = vertices[edge.a], B = vertices[edge.b];
      const { distance, t } = segmentDistance(p, q, A, B);
      if(distance >= pad) continue;
      // Only an edge on the link's level blocks it (not one on a floor above or below).
      const at = { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, z: p.z + (q.z - p.z) * t };
      const s = segmentDistance(A, B, at, at).t;
      if(Math.abs(A.z + (B.z - A.z) * s - at.z) <= LEVEL_TOLERANCE) return false;
    }
    // Follow the floor along the way, so a link can't jump between levels.
    const steps = Math.max(1, Math.ceil(length / 0.5));
    let z = p.z;
    for(let i = 1; i < steps; i++){
      const t = i / steps;
      const floor = floorAt(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t, z);
      if(floor === null) return false;
      z = floor;
    }
    return Math.abs(z - q.z) <= LEVEL_TOLERANCE;
  };

  const distance = (a: number, b: number) => Math.hypot(points[a].x - points[b].x, points[a].y - points[b].y);
  const sees = points.map(() => new Set<number>());
  for(let a = 0; a < points.length; a++){
    for(let b = a + 1; b < points.length; b++){
      if(canWalk(points[a], points[b])){
        sees[a].add(b);
        sees[b].add(a);
      }
    }
  }

  // A point is only needed where a route has to bend round it: for each two
  // points it sees that can't see each other, some other point on the same
  // side must give a route about as short, or it stays. Shallowest corners go first. A point
  // seeing fewer than two others stays, so the floor only it can see keeps a
  // way onto the path.
  const order = points.map((_, index) => index).sort((a, b) => turns[a] - turns[b]);
  const removed = new Set<number>();
  /** Which side of the line a-b point p is on. */
  const sideOf = (a: number, b: number, p: number): boolean =>
    (points[b].x - points[a].x) * (points[p].y - points[a].y) - (points[b].y - points[a].y) * (points[p].x - points[a].x) > 0;
  const bypassed = (p: number): boolean => {
    const seen = [...sees[p]];
    if(seen.length < 2) return false;
    for(let i = 0; i < seen.length; i++){
      const a = seen[i];
      for(let j = i + 1; j < seen.length; j++){
        const b = seen[j];
        if(sees[a].has(b)) continue;
        const via = (distance(a, p) + distance(p, b)) * 1.05;
        const side = sideOf(a, b, p);
        let other = false;
        for(const q of sees[a]){
          // The other way must pass the same side: both ways round an obstacle stay.
          if(q !== p && sees[q].has(b) && sideOf(a, b, q) === side && distance(a, q) + distance(q, b) <= via){
            other = true;
            break;
          }
        }
        if(!other) return false;
      }
    }
    return true;
  };
  for(const p of order){
    if(!bypassed(p)) continue;
    removed.add(p);
    for(const q of sees[p]) sees[q].delete(p);
    sees[p].clear();
  }

  const visible: [number, number, number][] = [];
  for(let a = 0; a < points.length; a++){
    for(const b of sees[a]){
      if(b > a) visible.push([a, b, distance(a, b)]);
    }
  }
  visible.sort((x, y) => x[2] - y[2]);

  // Drop links that pass (nearly) through another point, as the two shorter links cover them.
  const neighbours = points.map(() => new Set<number>());
  for(const [a, b] of visible){
    neighbours[a].add(b);
    neighbours[b].add(a);
  }
  const kept: [number, number, number][] = [];
  for(const link of visible){
    const [a, b, length] = link;
    let redundant = false;
    for(const c of neighbours[a]){
      if(c !== b && neighbours[b].has(c) && distance(a, c) + distance(c, b) <= length * 1.03){
        redundant = true;
        break;
      }
    }
    if(!redundant) kept.push(link);
  }

  // Each point keeps its shortest links; longer ones come back only to join parts that would be cut off.
  const degree = new Array(points.length).fill(0);
  const parent = points.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const chosen = new Set<string>();
  const path = new ForgeAreaPath();
  const take = (a: number, b: number) => {
    chosen.add(`${a},${b}`);
    degree[a]++;
    degree[b]++;
    parent[find(a)] = find(b);
  };
  for(const [a, b] of kept){
    if(degree[a] < opts.maxLinksPerPoint && degree[b] < opts.maxLinksPerPoint) take(a, b);
  }
  for(const [a, b] of kept){
    if(!chosen.has(`${a},${b}`) && find(a) !== find(b)) take(a, b);
  }

  // Points with no links help no one.
  const renumber = new Map<number, number>();
  points.forEach((point, index) => {
    if(degree[index] > 0) renumber.set(index, path.addPoint(point));
  });
  for(const key of chosen){
    const [a, b] = key.split(",").map(Number);
    path.link(renumber.get(a)!, renumber.get(b)!);
  }
  return { path, corners };
}
