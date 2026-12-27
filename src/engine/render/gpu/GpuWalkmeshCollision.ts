import { Vector3, type Matrix4 } from "@math";
import { BufferUsage, ShaderStage } from "@gpu";
import type { SegmentTrace } from "@engine/odyssey/emitter/emitterMotion";

/** Floats per BVH node: min.xyz, child-or-first; max.xyz, count (-1 = internal). */
export const COLLISION_NODE_FLOATS = 8;
/** Floats per triangle: v0, edge1, edge2, unit normal (each xyz + pad). */
export const COLLISION_TRIANGLE_FLOATS = 16;
/** Triangles per BVH leaf. */
const LEAF_SIZE = 4;

/** Walkmesh geometry a collision world is built from. */
export interface CollisionWalkmesh {
  faces: { a: number; b: number; c: number }[];
  vertices: Vector3[];
  matrixWorld?: Matrix4;
}

export interface CollisionBvh {
  nodes: Float32Array;
  triangles: Float32Array;
  nodeCount: number;
  triangleCount: number;
}

const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();

/** World-space corners of every non-degenerate face, 9 floats per triangle. */
export function collectWalkmeshTriangles(walkmeshes: Iterable<CollisionWalkmesh>): Float32Array {
  const out: number[] = [];
  for (const wok of walkmeshes) {
    const { faces, vertices, matrixWorld } = wok;
    for (const face of faces) {
      const va = vertices[face.a], vb = vertices[face.b], vc = vertices[face.c];
      if (!va || !vb || !vc) continue;
      _a.copy(va); _b.copy(vb); _c.copy(vc);
      if (matrixWorld) { _a.applyMatrix4(matrixWorld); _b.applyMatrix4(matrixWorld); _c.applyMatrix4(matrixWorld); }
      out.push(_a.x, _a.y, _a.z, _b.x, _b.y, _b.z, _c.x, _c.y, _c.z);
    }
  }
  return new Float32Array(out);
}

/**
 * Bounding volume hierarchy over world-space triangles (9 floats each),
 * median split on the widest centroid axis. Children of an internal node sit
 * next to each other (left, left + 1); leaves reference a run of the
 * reordered triangle records. Degenerate triangles are dropped.
 */
export function buildCollisionBvh(corners: Float32Array): CollisionBvh {
  const source: number[] = [];
  const normals: number[] = [];
  for (let t = 0, n = corners.length / 9; t < n; t++) {
    const o = t * 9;
    const e1x = corners[o + 3] - corners[o], e1y = corners[o + 4] - corners[o + 1], e1z = corners[o + 5] - corners[o + 2];
    const e2x = corners[o + 6] - corners[o], e2y = corners[o + 7] - corners[o + 1], e2z = corners[o + 8] - corners[o + 2];
    const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-10) continue;
    source.push(t);
    normals[t * 3] = nx / len; normals[t * 3 + 1] = ny / len; normals[t * 3 + 2] = nz / len;
  }
  const count = source.length;
  const centroid = (t: number, axis: number) => corners[t * 9 + axis] + corners[t * 9 + 3 + axis] + corners[t * 9 + 6 + axis];

  const nodes: number[] = [];
  const pushNode = () => { nodes.push(0, 0, 0, 0, 0, 0, 0, -1); return nodes.length / COLLISION_NODE_FLOATS - 1; };
  const bound = (node: number, start: number, end: number) => {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = start; i < end; i++) {
      const o = source[i] * 9;
      for (let k = 0; k < 9; k += 3) {
        const x = corners[o + k], y = corners[o + k + 1], z = corners[o + k + 2];
        if (x < x0) x0 = x; if (y < y0) y0 = y; if (z < z0) z0 = z;
        if (x > x1) x1 = x; if (y > y1) y1 = y; if (z > z1) z1 = z;
      }
    }
    const b = node * COLLISION_NODE_FLOATS;
    nodes[b] = x0; nodes[b + 1] = y0; nodes[b + 2] = z0;
    nodes[b + 4] = x1; nodes[b + 5] = y1; nodes[b + 6] = z1;
  };

  const root = pushNode();
  if (count === 0) {
    // Empty leaf: nothing to hit.
    nodes[7] = 0;
  } else {
    const stack: [number, number, number][] = [[root, 0, count]];
    while (stack.length) {
      const [node, start, end] = stack.pop()!;
      bound(node, start, end);
      const b = node * COLLISION_NODE_FLOATS;
      if (end - start <= LEAF_SIZE) {
        nodes[b + 3] = start;
        nodes[b + 7] = end - start;
        continue;
      }
      let axis = 0, widest = -1;
      for (let k = 0; k < 3; k++) {
        let lo = Infinity, hi = -Infinity;
        for (let i = start; i < end; i++) { const c = centroid(source[i], k); if (c < lo) lo = c; if (c > hi) hi = c; }
        if (hi - lo > widest) { widest = hi - lo; axis = k; }
      }
      const run = source.slice(start, end).sort((p, q) => centroid(p, axis) - centroid(q, axis));
      for (let i = 0; i < run.length; i++) source[start + i] = run[i];
      const mid = (start + end) >> 1;
      const left = pushNode();
      const right = pushNode();
      nodes[b + 3] = left;
      nodes[b + 7] = -1;
      stack.push([right, mid, end], [left, start, mid]);
    }
  }

  const triangles = new Float32Array(Math.max(count, 1) * COLLISION_TRIANGLE_FLOATS);
  for (let i = 0; i < count; i++) {
    const t = source[i], o = t * 9, d = i * COLLISION_TRIANGLE_FLOATS;
    triangles[d] = corners[o]; triangles[d + 1] = corners[o + 1]; triangles[d + 2] = corners[o + 2];
    for (let k = 0; k < 3; k++) {
      triangles[d + 4 + k] = corners[o + 3 + k] - corners[o + k];
      triangles[d + 8 + k] = corners[o + 6 + k] - corners[o + k];
      triangles[d + 12 + k] = normals[t * 3 + k];
    }
  }
  return { nodes: new Float32Array(nodes), triangles, nodeCount: nodes.length / COLLISION_NODE_FLOATS, triangleCount: count };
}

const HIT_EPSILON = 1e-4;
const EDGE_SLACK = 1e-4;

/** The first face of `bvh` on the segment from + t x delta, by the rules of the simulation shader's trace. */
export function traceCollisionBvh(bvh: CollisionBvh, from: Vector3, delta: Vector3, normal: Vector3): number | null {
  const { nodes, triangles } = bvh;
  const stack = [0];
  let best = 1;
  let hit = false;
  const inverse = (v: number) => 1 / (Math.abs(v) < 1e-12 ? 1e-12 : v);
  const ix = inverse(delta.x), iy = inverse(delta.y), iz = inverse(delta.z);
  while (stack.length) {
    const n = stack.pop()! * COLLISION_NODE_FLOATS;
    const x0 = (nodes[n] - from.x) * ix, x1 = (nodes[n + 4] - from.x) * ix;
    const y0 = (nodes[n + 1] - from.y) * iy, y1 = (nodes[n + 5] - from.y) * iy;
    const z0 = (nodes[n + 2] - from.z) * iz, z1 = (nodes[n + 6] - from.z) * iz;
    const near = Math.max(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1), 0);
    const far = Math.min(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1), best);
    if (near > far) continue;
    const first = nodes[n + 3], count = nodes[n + 7];
    if (count < 0) { stack.push(first + 1, first); continue; }
    for (let k = 0; k < count; k++) {
      const o = (first + k) * COLLISION_TRIANGLE_FLOATS;
      const e1x = triangles[o + 4], e1y = triangles[o + 5], e1z = triangles[o + 6];
      const e2x = triangles[o + 8], e2y = triangles[o + 9], e2z = triangles[o + 10];
      const px = delta.y * e2z - delta.z * e2y, py = delta.z * e2x - delta.x * e2z, pz = delta.x * e2y - delta.y * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-12) continue;
      const sx = from.x - triangles[o], sy = from.y - triangles[o + 1], sz = from.z - triangles[o + 2];
      const u = (sx * px + sy * py + sz * pz) / det;
      if (u < -EDGE_SLACK || u > 1 + EDGE_SLACK) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
      const v = (delta.x * qx + delta.y * qy + delta.z * qz) / det;
      if (v < -EDGE_SLACK || u + v > 1 + EDGE_SLACK) continue;
      const t = (e2x * qx + e2y * qy + e2z * qz) / det;
      if (t <= HIT_EPSILON || t >= best) continue;
      best = t;
      hit = true;
      normal.set(triangles[o + 12], triangles[o + 13], triangles[o + 14]);
    }
  }
  if (!hit) return null;
  if (normal.dot(delta) > 0) normal.multiplyScalar(-1);
  return best;
}

/**
 * The area's room walkmeshes (floors and walls) as a GPU BVH that the
 * particle simulation traces bouncing particles against. Bound as group 1
 * of the simulation pass; empty until an area's walkmeshes are loaded.
 */
export class GpuWalkmeshCollision {
  readonly layout: GPUBindGroupLayout;
  group: GPUBindGroup;
  /** True once an area's triangles are on the GPU. */
  loaded = false;
  triangleCount = 0;
  private bvh: CollisionBvh;
  /** Traces a particle's step on the CPU, for emitters that move there. */
  readonly trace: SegmentTrace = (from, delta, normal) => traceCollisionBvh(this.bvh, from, delta, normal);
  private nodes: GPUBuffer;
  private triangles: GPUBuffer;

  constructor(private readonly device: GPUDevice) {
    this.layout = device.createBindGroupLayout({
      label: 'walkmesh-collision',
      entries: [
        { binding: 0, visibility: ShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: ShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      ],
    });
    this.bvh = buildCollisionBvh(new Float32Array(0));
    [this.nodes, this.triangles, this.group] = this.upload(this.bvh);
  }

  /** Replace the collision world with these walkmeshes (area load). */
  setWalkmeshes(walkmeshes: Iterable<CollisionWalkmesh>): void {
    const bvh = buildCollisionBvh(collectWalkmeshTriangles(walkmeshes));
    this.release();
    this.bvh = bvh;
    [this.nodes, this.triangles, this.group] = this.upload(bvh);
    this.triangleCount = bvh.triangleCount;
    this.loaded = bvh.triangleCount > 0;
  }

  clear(): void {
    if (!this.loaded) return;
    this.setWalkmeshes([]);
  }

  dispose(): void {
    this.release();
    this.loaded = false;
  }

  private release(): void {
    this.nodes?.destroy();
    this.triangles?.destroy();
  }

  private upload(bvh: CollisionBvh): [GPUBuffer, GPUBuffer, GPUBindGroup] {
    const make = (label: string, data: Float32Array) => {
      const buffer = this.device.createBuffer({ label, size: data.byteLength, usage: BufferUsage.STORAGE | BufferUsage.COPY_DST });
      this.device.queue.writeBuffer(buffer, 0, data);
      return buffer;
    };
    const nodes = make('walkmesh-bvh-nodes', bvh.nodes);
    const triangles = make('walkmesh-bvh-triangles', bvh.triangles);
    const group = this.device.createBindGroup({
      label: 'walkmesh-collision',
      layout: this.layout,
      entries: [{ binding: 0, resource: { buffer: nodes } }, { binding: 1, resource: { buffer: triangles } }],
    });
    return [nodes, triangles, group];
  }
}
