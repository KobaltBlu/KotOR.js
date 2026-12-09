/**
 * Builds an area path (.pth) from the walkable floor of its room walkmeshes.
 *
 * The game's own paths are road networks: a chain of points down the middle
 * of each corridor, a point at each bend and junction, short branches into
 * rooms and alcoves, and loops only around real obstacles. Nearly every
 * point has two links, links don't cross, and they keep well clear of walls.
 *
 * This follows the same shape: the floor is drawn onto a grid, thinned to
 * its centre lines, stubs that only run into corners are cut, and each
 * centre line becomes a chain of points placed where it bends (and at least
 * every `maxLinkLength`).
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
  /** Grid cell size (metres); raised on very large floors. */
  cellSize?: number;
  /** Holes in the floor smaller than this (m²) are walked over, not around. */
  minObstacleArea?: number;
  /** Obstacles smaller than this (m²) are passed on one side, not looped round. */
  loopObstacleArea?: number;
  /** A creature's radius (metres): floor narrower than twice this carries no path. */
  creatureRadius?: number;
  /** Holes no thicker than this (metres): cracks and strips in the floor, walked over. */
  maxCrackWidth?: number;
  /**
   * Where things stand in the area (the entry, placed objects). When given,
   * only floor one of them stands on (or within a metre of) gets a path, so
   * pieces nothing can reach are left out.
   */
  occupied?: AreaPathPoint[];
  /** A branch must reach this far past its junction's open space to be kept (metres). */
  minBranchLength?: number;
  /** Longest link (metres). */
  maxLinkLength?: number;
  /** How far a link may stray from the centre line it follows (metres). */
  maxDeviation?: number;
  /** How close a link may pass to the floor's edge (metres), where the floor allows it. */
  linkClearance?: number;
  /** How far a dead end stops short of the wall (metres), where the floor allows it. */
  deadEndClearance?: number;
  /** No floor a creature fits on is left further than this from a point (metres, walking). */
  coverRadius?: number;
  /**
   * Floor wider than this (metres: a big room, an open field) is walked round
   * near its edge, a quarter of this in from the walls, instead of across its
   * middle. 0 leaves wide floor to its centre lines.
   */
  loopWidth?: number;
}

export interface PathGenerationResult {
  path: ForgeAreaPath;
}

const DEFAULTS: Required<PathGenerationOptions> = {
  cellSize: 0.25,
  minObstacleArea: 1,
  loopObstacleArea: 6,
  creatureRadius: 0.35,
  maxCrackWidth: 0.5,
  occupied: [],
  minBranchLength: 1.5,
  maxLinkLength: 12,
  maxDeviation: 2,
  linkClearance: 0.5,
  deadEndClearance: 1,
  coverRadius: 12,
  loopWidth: 10,
};

/** Floors further apart in height than this are different levels. */
const LEVEL_TOLERANCE = 1.5;
/** The grid is kept below this many cells by coarsening it. */
const MAX_CELLS = 2_000_000;

/** One level of floor on the grid: the height of each floor cell (NaN off the floor). */
interface Layer { z: Float32Array }

interface GraphNode { cell: number; edges: number[] }
interface GraphEdge { a: number; b: number; cells: number[]; dead: boolean }

/**
 * Exact Euclidean distance (in cells) from each floor cell to the nearest
 * cell off it, and which cell that is.
 */
function distanceTransform(walk: Uint8Array, nx: number, ny: number): { dist: Float32Array; site: Int32Array } {
  const INF = 1e20;
  const size = Math.max(nx, ny);
  const f = new Float64Array(size);
  const d = new Float64Array(size);
  const v = new Int32Array(size);
  const zb = new Float64Array(size + 1);
  const from = new Int32Array(size);
  const grid = new Float64Array(nx * ny);
  const rowOf = new Int32Array(nx * ny);
  const site = new Int32Array(nx * ny);
  for(let i = 0; i < nx * ny; i++) grid[i] = walk[i] ? INF : 0;
  const pass = (n: number) => {
    let k = 0;
    v[0] = 0;
    zb[0] = -INF;
    zb[1] = INF;
    for(let q = 1; q < n; q++){
      let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while(s <= zb[k]){
        k--;
        s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      zb[k] = s;
      zb[k + 1] = INF;
    }
    k = 0;
    for(let q = 0; q < n; q++){
      while(zb[k + 1] < q) k++;
      d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
      from[q] = v[k];
    }
  };
  for(let x = 0; x < nx; x++){
    for(let y = 0; y < ny; y++) f[y] = grid[y * nx + x];
    pass(ny);
    for(let y = 0; y < ny; y++){
      grid[y * nx + x] = d[y];
      rowOf[y * nx + x] = from[y];
    }
  }
  for(let y = 0; y < ny; y++){
    for(let x = 0; x < nx; x++) f[x] = grid[y * nx + x];
    pass(nx);
    for(let x = 0; x < nx; x++){
      grid[y * nx + x] = d[x];
      site[y * nx + x] = rowOf[y * nx + from[x]] * nx + from[x];
    }
  }
  const dist = new Float32Array(nx * ny);
  for(let i = 0; i < nx * ny; i++) dist[i] = Math.sqrt(grid[i]);
  return { dist, site };
}

/** Thin the floor to one-cell-wide centre lines (Zhang-Suen). */
function thin(walk: Uint8Array, nx: number, ny: number): Uint8Array {
  const img = walk.slice();
  const remove: number[] = [];
  let changed = true;
  while(changed){
    changed = false;
    for(let step = 0; step < 2; step++){
      remove.length = 0;
      for(let y = 1; y < ny - 1; y++){
        for(let x = 1; x < nx - 1; x++){
          const i = y * nx + x;
          if(!img[i]) continue;
          const p2 = img[i - nx], p3 = img[i - nx + 1], p4 = img[i + 1], p5 = img[i + nx + 1];
          const p6 = img[i + nx], p7 = img[i + nx - 1], p8 = img[i - 1], p9 = img[i - nx - 1];
          const b = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if(b < 2 || b > 6) continue;
          const a = (+(!p2 && p3)) + (+(!p3 && p4)) + (+(!p4 && p5)) + (+(!p5 && p6))
            + (+(!p6 && p7)) + (+(!p7 && p8)) + (+(!p8 && p9)) + (+(!p9 && p2));
          if(a !== 1) continue;
          if(step === 0 ? (p2 * p4 * p6 || p4 * p6 * p8) : (p2 * p4 * p8 || p2 * p6 * p8)) continue;
          remove.push(i);
        }
      }
      for(const i of remove) img[i] = 0;
      if(remove.length) changed = true;
    }
  }
  return img;
}

/**
 * The path for a floor made of `triangles`. Floors with no length to them
 * (a small open room) get an empty path.
 */
export function generateAreaPath(triangles: PathFloorTriangle[], options: PathGenerationOptions = {}): PathGenerationResult {
  const opts = { ...DEFAULTS, ...options };
  const path = new ForgeAreaPath();
  if(!triangles.length) return { path };

  // The grid over the floor's bounds, with a margin of empty cells.
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for(const t of triangles){
    for(const p of [t.a, t.b, t.c]){
      minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y);
    }
  }
  // A big outdoor area gets a sparser path: longer links, points further
  // apart, and a coarser grid, as the shipped areas have.
  let floorArea = 0;
  for(const t of triangles){
    floorArea += Math.abs((t.b.x - t.a.x) * (t.c.y - t.a.y) - (t.b.y - t.a.y) * (t.c.x - t.a.x)) / 2;
  }
  const scale = Math.max(1, Math.sqrt(floorArea) / 100);
  const coverRadius = opts.coverRadius * scale;
  const maxLinkLength = opts.maxLinkLength * scale;
  let cell = opts.cellSize * Math.min(scale, 2);
  while(((maxX - minX) / cell + 4) * ((maxY - minY) / cell + 4) > MAX_CELLS) cell *= 1.25;
  const nx = Math.ceil((maxX - minX) / cell) + 4;
  const ny = Math.ceil((maxY - minY) / cell) + 4;
  const ox = minX - 2 * cell, oy = minY - 2 * cell;
  const cellX = (i: number) => ox + ((i % nx) + 0.5) * cell;
  const cellY = (i: number) => oy + (Math.floor(i / nx) + 0.5) * cell;

  // Triangles that share a corner are one piece of floor.
  const vertexKey = (p: AreaPathPoint) => `${Math.round(p.x * 50)},${Math.round(p.y * 50)},${Math.round(p.z * 4)}`;
  const parent = triangles.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const byVertex = new Map<string, number>();
  triangles.forEach((t, index) => {
    for(const p of [t.a, t.b, t.c]){
      const key = vertexKey(p);
      const other = byVertex.get(key);
      if(other === undefined) byVertex.set(key, index);
      else parent[find(index)] = find(other);
    }
  });

  // Draw each piece onto the grid: the cells whose centres it covers, with its height there.
  const pieces = new Map<number, Map<number, number>>();
  triangles.forEach((t, index) => {
    const root = find(index);
    let cells = pieces.get(root);
    if(!cells) pieces.set(root, cells = new Map());
    const A = t.a, B = t.b, C = t.c;
    const det = (B.y - C.y) * (A.x - C.x) + (C.x - B.x) * (A.y - C.y);
    if(Math.abs(det) < 1e-12) return;
    const x0 = Math.max(0, Math.floor((Math.min(A.x, B.x, C.x) - ox) / cell));
    const x1 = Math.min(nx - 1, Math.floor((Math.max(A.x, B.x, C.x) - ox) / cell));
    const y0 = Math.max(0, Math.floor((Math.min(A.y, B.y, C.y) - oy) / cell));
    const y1 = Math.min(ny - 1, Math.floor((Math.max(A.y, B.y, C.y) - oy) / cell));
    for(let gy = y0; gy <= y1; gy++){
      const y = oy + (gy + 0.5) * cell;
      for(let gx = x0; gx <= x1; gx++){
        const x = ox + (gx + 0.5) * cell;
        const l1 = ((B.y - C.y) * (x - C.x) + (C.x - B.x) * (y - C.y)) / det;
        const l2 = ((C.y - A.y) * (x - C.x) + (A.x - C.x) * (y - C.y)) / det;
        const l3 = 1 - l1 - l2;
        if(l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9) continue;
        cells.set(gy * nx + gx, l1 * A.z + l2 * B.z + l3 * C.z);
      }
    }
  });

  // Pieces that overlap at different heights (a walkway over a floor) go on separate layers.
  const layers: Layer[] = [];
  const ordered = [...pieces.values()].sort((a, b) => b.size - a.size);
  for(const cells of ordered){
    let layer = layers.find((candidate) => {
      for(const [i, z] of cells){
        const there = candidate.z[i];
        if(!Number.isNaN(there) && Math.abs(there - z) > LEVEL_TOLERANCE) return false;
      }
      return true;
    });
    if(!layer){
      layer = { z: new Float32Array(nx * ny).fill(NaN) };
      layers.push(layer);
    }
    for(const [i, z] of cells){
      if(Number.isNaN(layer.z[i])) layer.z[i] = z;
    }
  }

  const N8 = [-nx - 1, -nx, -nx + 1, -1, 1, nx - 1, nx, nx + 1];
  const pointOf = new Map<string, number>();
  const pointLayer: number[] = [];

  layers.forEach((layer, layerIndex) => {
    const walk = new Uint8Array(nx * ny);
    for(let i = 0; i < nx * ny; i++) walk[i] = Number.isNaN(layer.z[i]) ? 0 : 1;

    // Walk over small holes (debris, slivers between faces) and thin cracks rather than around them.
    const inside = distanceTransform(walk.map((w) => (w ? 0 : 1)), nx, ny).dist;
    const seen = new Uint8Array(nx * ny);
    const stack: number[] = [];
    const smallObstacles: number[][] = [];
    for(let start = 0; start < nx * ny; start++){
      if(walk[start] || seen[start]) continue;
      const region: number[] = [];
      let outside = false;
      stack.push(start);
      seen[start] = 1;
      while(stack.length){
        const i = stack.pop()!;
        region.push(i);
        const x = i % nx, y = (i - x) / nx;
        if(x === 0 || y === 0 || x === nx - 1 || y === ny - 1){
          outside = true;
          continue;
        }
        for(const j of [i - 1, i + 1, i - nx, i + nx]){
          if(!walk[j] && !seen[j]){
            seen[j] = 1;
            stack.push(j);
          }
        }
      }
      const area = region.length * cell * cell;
      const thickness = 2 * region.reduce((m, i) => Math.max(m, inside[i]), 0) * cell;
      if(!outside && (area < opts.minObstacleArea || thickness <= opts.maxCrackWidth)){
        for(const i of region) walk[i] = 1;
      }else if(!outside && area < opts.loopObstacleArea){
        smallObstacles.push(region);
      }
    }
    // Filled cells take the height of the floor beside them.
    const z = layer.z.slice();
    for(let pass = 0; pass < 8; pass++){
      let missing = false;
      for(let i = nx; i < nx * ny - nx; i++){
        if(!walk[i] || !Number.isNaN(z[i])) continue;
        for(const o of N8){
          if(!Number.isNaN(z[i + o])){
            z[i] = z[i + o];
            break;
          }
        }
        if(Number.isNaN(z[i])) missing = true;
      }
      if(!missing) break;
    }

    // Only floor something stands on, when that is known.
    if(opts.occupied.length){
      const reach = new Uint8Array(nx * ny);
      const queue: number[] = [];
      for(const p of opts.occupied){
        const gx = Math.floor((p.x - ox) / cell), gy = Math.floor((p.y - oy) / cell);
        const r = Math.ceil(1 / cell);
        for(let dy = -r; dy <= r; dy++){
          for(let dx = -r; dx <= r; dx++){
            const x = gx + dx, y = gy + dy;
            if(x < 0 || y < 0 || x >= nx || y >= ny) continue;
            const i = y * nx + x;
            if(walk[i] && !reach[i] && Math.abs(z[i] - p.z) <= LEVEL_TOLERANCE){
              reach[i] = 1;
              queue.push(i);
            }
          }
        }
      }
      for(let q = 0; q < queue.length; q++){
        for(const o of N8){
          const j = queue[q] + o;
          if(walk[j] && !reach[j]){
            reach[j] = 1;
            queue.push(j);
          }
        }
      }
      for(let i = 0; i < nx * ny; i++) if(!reach[i]) walk[i] = 0;
    }

    const transform = distanceTransform(walk, nx, ny);
    const dt = transform.dist;

    // A centre line that matters runs between walls far apart (a corridor's
    // two sides, about twice its distance from either). One that only runs
    // into a corner or off a jag in the wall runs between two wall points
    // close together. Mark the cells that run between far-apart walls.
    const between = new Uint8Array(nx * ny);
    for(let i = nx + 1; i < nx * ny - nx - 1; i++){
      if(!walk[i] || dt[i] < 1) continue;
      const si = transform.site[i], sx = si % nx, sy = (si - sx) / nx;
      let spread = 0;
      for(const o of N8){
        if(!walk[i + o]) continue;
        const sj = transform.site[i + o], jx = sj % nx, jy = (sj - jx) / nx;
        spread = Math.max(spread, Math.hypot(jx - sx, jy - sy));
      }
      if(spread >= 1.6 * dt[i]) between[i] = 1;
    }

    // The path runs where a creature fits: the floor shrunk by its radius.
    const core = new Uint8Array(nx * ny);
    const radius = opts.creatureRadius / cell;
    for(let i = 0; i < nx * ny; i++) core[i] = walk[i] && dt[i] >= radius ? 1 : 0;

    // A small obstacle is joined to the nearest other wall by a one-cell cut,
    // so the centre lines pass it on one side instead of looping round it.
    const obstacleOf = new Int32Array(nx * ny).fill(-1);
    smallObstacles.forEach((region, id) => { for(const i of region) obstacleOf[i] = id; });
    smallObstacles.forEach((region, id) => {
      const from = new Map<number, number>();
      const queue: number[] = [];
      for(const i of region){
        for(const j of [i - 1, i + 1, i - nx, i + nx]){
          if(walk[j] && !from.has(j)){
            from.set(j, -1);
            queue.push(j);
          }
        }
      }
      for(let q = 0; q < queue.length; q++){
        const i = queue[q];
        for(const j of [i - 1, i + 1, i - nx, i + nx]){
          if(!walk[j] && obstacleOf[j] !== id){
            for(let k = i; k !== -1; k = from.get(k)!) core[k] = 0;
            return;
          }
          if(walk[j] && !from.has(j)){
            from.set(j, i);
            queue.push(j);
          }
        }
      }
    });
    // Wide floor is walked round near its edge, as the game's paths do in
    // big rooms and open fields: its deep middle is kept out of the centre
    // lines, so they loop round it, following the walls a little way in.
    const lanes = core.slice();
    if(opts.loopWidth > 0){
      const depth = opts.loopWidth / 2 / cell;
      const minCells = 1 / (cell * cell);
      const seenDeep = new Uint8Array(nx * ny);
      for(let start = 0; start < nx * ny; start++){
        if(seenDeep[start] || !core[start] || dt[start] < depth) continue;
        const region = [start];
        seenDeep[start] = 1;
        for(let q = 0; q < region.length; q++){
          for(const o of N8){
            const j = region[q] + o;
            if(!seenDeep[j] && core[j] && dt[j] >= depth){
              seenDeep[j] = 1;
              region.push(j);
            }
          }
        }
        if(region.length >= minCells) for(const i of region) lanes[i] = 0;
      }
    }
    const skeleton = thin(lanes, nx, ny);

    // Centre-line cells join orthogonally, and diagonally only where no orthogonal step joins them.
    const DIAGONALS: [number, number, number][] = [[-nx - 1, -nx, -1], [-nx + 1, -nx, 1], [nx - 1, nx, -1], [nx + 1, nx, 1]];
    const neighbours = (i: number): number[] => {
      const out: number[] = [];
      for(const o of [-nx, -1, 1, nx]) if(skeleton[i + o]) out.push(i + o);
      for(const [o, s1, s2] of DIAGONALS){
        if(skeleton[i + o] && !skeleton[i + s1] && !skeleton[i + s2]) out.push(i + o);
      }
      return out;
    };

    // Nodes are cells that end a line or join several; touching ones are one node.
    const nodeOfCell = new Map<number, number>();
    const nodes: GraphNode[] = [];
    const isNodeCell = (i: number) => neighbours(i).length !== 2;
    for(let i = 0; i < nx * ny; i++){
      if(!skeleton[i] || nodeOfCell.has(i) || !isNodeCell(i)) continue;
      const id = nodes.length;
      const cluster: number[] = [i];
      nodeOfCell.set(i, id);
      for(let k = 0; k < cluster.length; k++){
        for(const o of N8){
          const j = cluster[k] + o;
          if(skeleton[j] && !nodeOfCell.has(j) && isNodeCell(j)){
            nodeOfCell.set(j, id);
            cluster.push(j);
          }
        }
      }
      // The node sits at its most open cell.
      let best = cluster[0];
      for(const c of cluster) if(dt[c] > dt[best]) best = c;
      nodes.push({ cell: best, edges: [] });
    }

    // Edges are the lines of cells between nodes.
    const edges: GraphEdge[] = [];
    const used = new Uint8Array(nx * ny);
    const trace = (from: number, start: number, fromNode: number) => {
      const cells = [nodes[fromNode].cell, start];
      let prev = from, at = start;
      used[at] = 1;
      while(!nodeOfCell.has(at)){
        const next = neighbours(at).find((j) => j !== prev && (!used[j] || nodeOfCell.has(j)));
        if(next === undefined) break;
        prev = at;
        at = next;
        if(!nodeOfCell.has(at)) used[at] = 1;
        cells.push(at);
      }
      const toNode = nodeOfCell.get(at);
      if(toNode === undefined) return;
      cells[cells.length - 1] = nodes[toNode].cell;
      const id = edges.length;
      edges.push({ a: fromNode, b: toNode, cells, dead: false });
      nodes[fromNode].edges.push(id);
      nodes[toNode].edges.push(id);
    };
    for(const [i, id] of nodeOfCell){
      for(const j of neighbours(i)){
        if(!nodeOfCell.has(j) && !used[j]) trace(i, j, id);
      }
    }
    // Rings with no junction on them get a node of their own.
    for(let i = 0; i < nx * ny; i++){
      if(!skeleton[i] || used[i] || nodeOfCell.has(i)) continue;
      const id = nodes.length;
      nodes.push({ cell: i, edges: [] });
      nodeOfCell.set(i, id);
      const next = neighbours(i);
      if(next.length) trace(i, next[0], id);
    }

    const degree = (n: number) => nodes[n].edges.reduce((sum, e) => sum + (edges[e].a === edges[e].b ? 2 : 1), 0);
    const lengthOf = (cells: number[]) => {
      let length = 0;
      for(let k = 1; k < cells.length; k++) length += Math.hypot(cellX(cells[k]) - cellX(cells[k - 1]), cellY(cells[k]) - cellY(cells[k - 1]));
      return length;
    };
    const dropEdge = (e: number) => {
      edges[e].dead = true;
      for(const n of [edges[e].a, edges[e].b]) nodes[n].edges = nodes[n].edges.filter((x) => x !== e);
    };
    /** Join the two lines through a node with two edges into one. */
    const mergeThrough = (n: number) => {
      const [e1, e2] = nodes[n].edges;
      if(e1 === undefined || e2 === undefined || e1 === e2) return;
      const E1 = edges[e1], E2 = edges[e2];
      const c1 = E1.b === n ? E1.cells : [...E1.cells].reverse();
      const c2 = E2.a === n ? E2.cells : [...E2.cells].reverse();
      const start = E1.b === n ? E1.a : E1.b;
      const end = E2.a === n ? E2.b : E2.a;
      dropEdge(e1);
      dropEdge(e2);
      const id = edges.length;
      edges.push({ a: start, b: end, cells: [...c1, ...c2.slice(1)], dead: false });
      nodes[start].edges.push(id);
      nodes[end].edges.push(id);
    };
    const mergeChains = () => nodes.forEach((node, n) => {
      if(node.edges.length === 2 && degree(n) === 2) mergeThrough(n);
    });
    mergeChains();

    /** Whether most of a line runs between far-apart walls. */
    const runsBetweenWalls = (cells: number[]): boolean => {
      let yes = 0, total = 0;
      for(let k = 1; k < cells.length - 1; k++){
        total++;
        const c = cells[k];
        if(between[c] || N8.some((o) => between[c + o])) yes++;
      }
      return total === 0 || yes >= total * 0.5;
    };

    // Cut stubs that only run into a corner or off a jag in the wall: a
    // branch must reach well past its junction's open space, between walls.
    for(let round = 0; round < 50; round++){
      const cut: { e: number; junction: number }[] = [];
      edges.forEach((edge, e) => {
        if(edge.dead || edge.a === edge.b) return;
        const [tip, junction] = degree(edge.a) === 1 ? [edge.a, edge.b] : [edge.b, edge.a];
        if(degree(tip) !== 1 || degree(junction) < 3) return;
        const open = dt[nodes[junction].cell] * cell;
        const short = lengthOf(edge.cells) - open < Math.max(opts.minBranchLength, 0.6 * open);
        if(short || !runsBetweenWalls(edge.cells)) cut.push({ e, junction });
      });
      if(!cut.length) break;
      // A junction keeps at least one branch, so a line still reaches into each end.
      const left = new Map<number, number>();
      for(const { e, junction } of cut){
        if(!left.has(junction)) left.set(junction, degree(junction));
        if(left.get(junction)! <= 1) continue;
        left.set(junction, left.get(junction)! - 1);
        dropEdge(e);
      }
      mergeChains();
    }

    // Dead ends stop short of the wall.
    const trimEnd = (edge: GraphEdge, atStart: boolean) => {
      const cells = atStart ? edge.cells : [...edge.cells].reverse();
      const most = cells.reduce((m, c) => Math.max(m, dt[c]), 0);
      const want = Math.min(opts.deadEndClearance / cell, most * 0.8);
      let k = 0;
      while(k < cells.length - 2 && dt[cells[k]] < want) k++;
      const kept = cells.slice(k);
      edge.cells = atStart ? kept : kept.reverse();
    };
    for(const edge of edges){
      if(edge.dead) continue;
      if(degree(edge.a) === 1) trimEnd(edge, true);
      if(degree(edge.b) === 1) trimEnd(edge, false);
    }

    /** Whether a straight walk from cell a to cell b stays on this floor, `need` cells clear of its edge. */
    const clear = (a: number, b: number, need: number): boolean => {
      const ax = cellX(a), ay = cellY(a), bx = cellX(b), by = cellY(b);
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (cell * 0.5)));
      for(let s = 0; s <= steps; s++){
        const x = ax + (bx - ax) * s / steps, y = ay + (by - ay) * s / steps;
        const i = Math.floor((y - oy) / cell) * nx + Math.floor((x - ox) / cell);
        if(!walk[i] || dt[i] < need) return false;
      }
      return true;
    };

    const addPoint = (c: number): number => {
      const key = `${layerIndex}:${c}`;
      let index = pointOf.get(key);
      if(index === undefined){
        index = path.addPoint({ x: cellX(c), y: cellY(c), z: Number.isNaN(z[c]) ? 0 : z[c] });
        pointOf.set(key, index);
        pointLayer[index] = layerIndex;
      }
      return index;
    };

    /** The cells of a line to keep as points: where it bends, no link too long or too close to a wall. */
    const simplify = (cells: number[], ring: boolean): number[] => {
      const keep = new Set<number>([0, cells.length - 1]);
      // A ring needs points round it, not just its one node.
      if(ring) keep.add(cells.length >> 1);
      const spans: [number, number][] = ring
        ? [[0, cells.length >> 1], [cells.length >> 1, cells.length - 1]]
        : [[0, cells.length - 1]];
      while(spans.length){
        const [i, j] = spans.pop()!;
        if(j - i < 2) continue;
        const ax = cellX(cells[i]), ay = cellY(cells[i]), bx = cellX(cells[j]), by = cellY(cells[j]);
        const length = Math.hypot(bx - ax, by - ay);
        let worst = -1, worstDistance = 0, narrowest = Infinity;
        for(let k = i + 1; k < j; k++){
          const px = cellX(cells[k]), py = cellY(cells[k]);
          const distance = length > 0
            ? Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / length
            : Math.hypot(px - ax, py - ay);
          if(distance > worstDistance){
            worstDistance = distance;
            worst = k;
          }
          narrowest = Math.min(narrowest, dt[cells[k]]);
        }
        const need = Math.min(opts.linkClearance / cell, narrowest * 0.9);
        const tolerance = Math.max(cell, Math.min(opts.maxDeviation, 0.5 * narrowest * cell));
        let split = -1;
        if(worstDistance > tolerance || !clear(cells[i], cells[j], need)) split = worst > i ? worst : (i + j) >> 1;
        else if(length > maxLinkLength) split = (i + j) >> 1;
        if(split <= i || split >= j) continue;
        keep.add(split);
        spans.push([i, split], [split, j]);
      }
      return [...keep].sort((x, y) => x - y).map((k) => cells[k]);
    };
    // Which link each cell of a centre line lies on, so a later line can join it part way.
    const segments: { a: number; b: number; cells: number[] }[] = [];
    const segmentOf = new Int32Array(nx * ny).fill(-1);
    const addSegment = (a: number, b: number, cells: number[]) => {
      const id = segments.length;
      segments.push({ a, b, cells });
      for(const c of cells) segmentOf[c] = id;
    };
    const addChain = (cells: number[], ring = false) => {
      const kept = simplify(cells, ring);
      const chain = kept.map(addPoint);
      let from = 0;
      for(let k = 1; k < chain.length; k++){
        path.link(chain[k - 1], chain[k]);
        const to = cells.indexOf(kept[k], from);
        addSegment(chain[k - 1], chain[k], cells.slice(from, to + 1));
        from = to;
      }
    };
    /** A point at cell c, splitting the link it lies on so whatever joins there joins the path. */
    const joinAt = (c: number): number => {
      const id = segmentOf[c];
      if(pointOf.has(`${layerIndex}:${c}`) || id < 0) return addPoint(c);
      const segment = segments[id];
      const at = segment.cells.indexOf(c);
      const index = addPoint(c);
      path.unlink(segment.a, segment.b);
      path.link(segment.a, index);
      path.link(index, segment.b);
      addSegment(segment.a, index, segment.cells.slice(0, at + 1));
      addSegment(index, segment.b, segment.cells.slice(at));
      return index;
    };

    // Each centre line becomes a chain of points.
    const layerPoints: number[] = [];
    for(const edge of edges){
      if(edge.dead || edge.cells.length < 2) continue;
      addChain(edge.cells, edge.a === edge.b);
      layerPoints.push(edge.cells[0], edge.cells[edge.cells.length - 1]);
    }
    for(const [key, index] of pointOf){
      if(pointLayer[index] === layerIndex) layerPoints.push(Number(key.slice(key.indexOf(':') + 1)));
    }

    // Open floor far from every point (a wide hall, an open field) gets a
    // line out to it from the nearest point, until no floor a creature fits
    // on is further than coverRadius from one.
    const reach = new Float32Array(nx * ny);
    const back = new Int32Array(nx * ny);
    const STEP = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2];
    const MOVES = [-nx, -1, 1, nx, -nx - 1, -nx + 1, nx - 1, nx + 1];
    // Every cell of every line counts: floor beside a line is covered by it.
    const sources = new Set<number>(layerPoints);
    for(const segment of segments) for(const c of segment.cells) sources.add(c);
    // Scraps of floor too small to need a path of their own are left alone.
    const open = core.slice();
    {
      const label = new Int32Array(nx * ny).fill(-1);
      let next = 0;
      for(let start = 0; start < nx * ny; start++){
        if(!open[start] || label[start] >= 0) continue;
        const region = [start];
        label[start] = next;
        let hasSource = false;
        for(let q = 0; q < region.length; q++){
          const c = region[q];
          if(sources.has(c)) hasSource = true;
          for(const m of MOVES){
            const n = c + m;
            if(open[n] && label[n] < 0){
              label[n] = next;
              region.push(n);
            }
          }
        }
        next++;
        if(!hasSource && region.length * cell * cell < coverRadius * coverRadius * 0.5){
          for(const c of region) open[c] = 0;
        }
      }
    }
    reach.fill(Infinity);
    back.fill(-1);
    /** Lower the walking distance from the nearest point, outward from new points (a bucketed Dijkstra). */
    const relax = (seeds: Iterable<number>) => {
      const buckets: number[][] = [];
      for(const c of seeds){
        if(!open[c]) continue;
        reach[c] = 0;
        back[c] = -1;
        (buckets[0] ??= []).push(c);
      }
      for(let b = 0; b < buckets.length; b++){
        const bucket = buckets[b];
        if(!bucket) continue;
        for(let q = 0; q < bucket.length; q++){
          const c = bucket[q];
          if(Math.floor(reach[c] * 4) !== b) continue;
          for(let m = 0; m < 8; m++){
            const n = c + MOVES[m];
            if(!open[n]) continue;
            const d = reach[c] + STEP[m];
            if(d < reach[n]){
              reach[n] = d;
              back[n] = c;
              (buckets[Math.floor(d * 4)] ??= []).push(n);
            }
          }
        }
      }
    };
    relax(sources);
    const coverEnds: number[] = [];
    for(let round = 0; round < 500; round++){
      // The furthest floor; floor no point reaches gets a start of its own.
      let far = -1, farReach = coverRadius / cell, lonely = -1;
      for(let c = 0; c < nx * ny; c++){
        if(!open[c]) continue;
        if(reach[c] === Infinity){
          if(lonely < 0 || dt[c] > dt[lonely]) lonely = c;
        }else if(reach[c] > farReach){
          farReach = reach[c];
          far = c;
        }
      }
      if(far < 0){
        if(lonely < 0) break;
        // Start from the most open spot of the unreached floor.
        addPoint(lonely);
        relax([lonely]);
        continue;
      }
      // Walk back from the furthest floor to its nearest point, keeping to the middle where it can.
      const line: number[] = [];
      for(let c = far; c >= 0; c = back[c]) line.push(c);
      relax(line);
      // Its far end stops short of the wall, like any dead end.
      while(line.length > 2 && dt[line[0]] * cell < opts.deadEndClearance && dt[line[1]] >= dt[line[0]]) line.shift();
      line.reverse();
      // Split the link it starts on first, so the new chain hangs off the path.
      joinAt(line[0]);
      addChain(line);
      coverEnds.push(line[line.length - 1]);
    }

    // A line out into open floor runs on to the nearest line ahead of it
    // where it can, so open ground gets crossing roads rather than dead ends.
    if(coverEnds.length){
      const side = (u: AreaPathPoint, v: AreaPathPoint, w: AreaPathPoint) => (v.x - u.x) * (w.y - u.y) - (v.y - u.y) * (w.x - u.x);
      const crossesALink = (p: AreaPathPoint, q: AreaPathPoint, own: Set<number>): boolean => {
        for(const [c, d] of path.links){
          if(own.has(c) || own.has(d) || pointLayer[c] !== layerIndex) continue;
          const r = path.points[c], t = path.points[d];
          if(side(p, q, r) * side(p, q, t) < 0 && side(r, t, p) * side(r, t, q) < 0) return true;
        }
        return false;
      };
      const need = opts.linkClearance / cell;
      for(const end of coverEnds){
        const from = pointOf.get(`${layerIndex}:${end}`);
        if(from === undefined || path.neighbours(from).length !== 1) continue;
        // The spoke's own points, back to where it hangs off the path.
        const own = new Set<number>([from]);
        for(let at = from, prev = -1; ;){
          const next = path.neighbours(at).find((n) => n !== prev);
          if(next === undefined) break;
          own.add(next);
          if(path.neighbours(next).length !== 2) break;
          prev = at;
          at = next;
        }
        const p = path.points[from], back = path.points[path.neighbours(from)[0]];
        const dx = p.x - back.x, dy = p.y - back.y, dl = Math.hypot(dx, dy) || 1;
        const ex = cellX(end), ey = cellY(end);
        const candidates: { c: number; d: number }[] = [];
        segments.forEach((segment) => {
          if(own.has(segment.a) && own.has(segment.b)) return;
          for(const c of segment.cells){
            const d = Math.hypot(cellX(c) - ex, cellY(c) - ey);
            if(d < 1.5 || d > 2 * coverRadius) continue;
            // Ahead of the spoke, not back along it.
            if(((cellX(c) - ex) * dx + (cellY(c) - ey) * dy) / (d * dl) < -0.2) continue;
            candidates.push({ c, d });
          }
        });
        candidates.sort((a, b) => a.d - b.d);
        for(const { c } of candidates.slice(0, 400)){
          if(Math.abs(c - end) < 1 || !clear(end, c, need)) continue;
          const target = { x: cellX(c), y: cellY(c), z: p.z };
          const ownTarget = new Set(own);
          const id = segmentOf[c];
          if(id >= 0){ ownTarget.add(segments[id].a); ownTarget.add(segments[id].b); }
          if(crossesALink(p, target, ownTarget)) continue;
          // The cells along the way, so the new line gets points no further apart than any other.
          const steps = Math.max(1, Math.ceil(Math.hypot(target.x - ex, target.y - ey) / cell));
          const line: number[] = [];
          for(let s = 0; s <= steps; s++){
            const x = ex + (target.x - ex) * s / steps, y = ey + (target.y - ey) * s / steps;
            const i = Math.floor((y - oy) / cell) * nx + Math.floor((x - ox) / cell);
            if(line[line.length - 1] !== i) line.push(i);
          }
          line[0] = end;
          line[line.length - 1] = c;
          joinAt(c);
          addChain(line);
          break;
        }
      }
    }
  });

  // Where levels meet (a ramp up to a walkway), join the ends that face each other.
  if(layers.length > 1){
    path.points.forEach((p, i) => {
      if(path.neighbours(i).length > 1) return;
      let best = -1, bestDistance = 3;
      path.points.forEach((q, j) => {
        if(pointLayer[j] === pointLayer[i] || Math.abs(q.z - p.z) > 1) return;
        const distance = Math.hypot(q.x - p.x, q.y - p.y);
        if(distance < bestDistance){
          bestDistance = distance;
          best = j;
        }
      });
      if(best >= 0) path.link(i, best);
    });
  }

  // A point left with no links helps no one.
  for(let i = path.points.length - 1; i >= 0; i--){
    if(!path.neighbours(i).length) path.removePoint(i);
  }

  return { path };
}
