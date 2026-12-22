import { describe, expect, it } from "@jest/globals";
import { Matrix4, Vector3 } from "@math";
import {
  buildCollisionBvh, collectWalkmeshTriangles, COLLISION_NODE_FLOATS, COLLISION_TRIANGLE_FLOATS,
} from "@engine/render/gpu/GpuWalkmeshCollision";

/** CPU mirror of the shader's trace: first hit fraction along a -> a + d, or Infinity. */
function trace(bvh: ReturnType<typeof buildCollisionBvh>, a: number[], d: number[]): { t: number; tri: number } {
  let best = 1, tri = -1;
  const stack = [0];
  while (stack.length) {
    const n = stack.pop()! * COLLISION_NODE_FLOATS;
    const nodes = bvh.nodes;
    let near = 0, far = best;
    for (let k = 0; k < 3; k++) {
      const inv = 1 / (Math.abs(d[k]) < 1e-12 ? 1e-12 : d[k]);
      const t0 = (nodes[n + k] - a[k]) * inv, t1 = (nodes[n + 4 + k] - a[k]) * inv;
      near = Math.max(near, Math.min(t0, t1));
      far = Math.min(far, Math.max(t0, t1));
    }
    if (near > far) continue;
    const count = nodes[n + 7], first = nodes[n + 3];
    if (count < 0) { stack.push(first + 1, first); continue; }
    for (let i = first; i < first + count; i++) {
      const o = i * COLLISION_TRIANGLE_FLOATS, T = bvh.triangles;
      const v0 = new Vector3(T[o], T[o + 1], T[o + 2]), e1 = new Vector3(T[o + 4], T[o + 5], T[o + 6]), e2 = new Vector3(T[o + 8], T[o + 9], T[o + 10]);
      const dir = new Vector3(d[0], d[1], d[2]);
      const pv = new Vector3().crossVectors(dir, e2);
      const det = e1.dot(pv);
      if (Math.abs(det) < 1e-12) continue;
      const s = new Vector3(a[0], a[1], a[2]).sub(v0);
      const u = s.dot(pv) / det;
      if (u < 0 || u > 1) continue;
      const q = new Vector3().crossVectors(s, e1);
      const v = dir.dot(q) / det;
      if (v < 0 || u + v > 1) continue;
      const t = e2.dot(q) / det;
      if (t > 1e-4 && t < best) { best = t; tri = i; }
    }
  }
  return { t: tri < 0 ? Infinity : best, tri };
}

/** A 10x10 floor at z 0 split into a grid, plus a wall at x = 5. */
function room(): Float32Array {
  const faces: { a: number; b: number; c: number }[] = [];
  const vertices: Vector3[] = [];
  for (let y = 0; y <= 10; y++) for (let x = 0; x <= 10; x++) vertices.push(new Vector3(x - 5, y - 5, 0));
  for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) {
    const i = y * 11 + x;
    faces.push({ a: i, b: i + 1, c: i + 12 }, { a: i, b: i + 12, c: i + 11 });
  }
  const w = vertices.length;
  vertices.push(new Vector3(5, -5, 0), new Vector3(5, 5, 0), new Vector3(5, 5, 4), new Vector3(5, -5, 4));
  faces.push({ a: w, b: w + 1, c: w + 2 }, { a: w, b: w + 2, c: w + 3 });
  return collectWalkmeshTriangles([{ faces, vertices }]);
}

describe("walkmesh collision BVH", () => {
  it("keeps every triangle with unit normals and bounded leaves", () => {
    const bvh = buildCollisionBvh(room());
    expect(bvh.triangleCount).toBe(202);
    expect(bvh.nodeCount).toBeGreaterThan(1);
    const n = bvh.triangles;
    expect(Math.hypot(n[12], n[13], n[14])).toBeCloseTo(1);
    for (let i = 0; i < bvh.nodeCount; i++) expect(bvh.nodes[i * COLLISION_NODE_FLOATS + 7]).toBeLessThanOrEqual(4);
  });

  it("finds floor and wall hits along a step and misses clear steps", () => {
    const bvh = buildCollisionBvh(room());
    const floor = trace(bvh, [1.3, -2.2, 1], [0.1, 0, -2]);
    expect(floor.t).toBeCloseTo(0.5);
    expect(bvh.triangles[floor.tri * COLLISION_TRIANGLE_FLOATS + 14]).toBeCloseTo(1);
    const wall = trace(bvh, [4, 0.5, 2], [2, 0, 0]);
    expect(wall.t).toBeCloseTo(0.5);
    expect(Math.abs(bvh.triangles[wall.tri * COLLISION_TRIANGLE_FLOATS + 12])).toBeCloseTo(1);
    expect(trace(bvh, [0, 0, 1], [1, 1, 0.5]).t).toBe(Infinity);
    expect(trace(bvh, [7, 0, 2], [1, 0, -0.5]).t).toBe(Infinity);
  });

  it("places walkmeshes in the world and drops degenerate faces", () => {
    const corners = collectWalkmeshTriangles([{
      faces: [{ a: 0, b: 1, c: 2 }, { a: 0, b: 0, c: 1 }],
      vertices: [new Vector3(0, 0, 0), new Vector3(1, 0, 0), new Vector3(0, 1, 0)],
      matrixWorld: new Matrix4().makeTranslation(10, 0, 2),
    }]);
    expect(corners[0]).toBe(10);
    expect(corners[2]).toBe(2);
    expect(buildCollisionBvh(corners).triangleCount).toBe(1);
  });

  it("builds an empty leaf when there is nothing to hit", () => {
    const bvh = buildCollisionBvh(new Float32Array(0));
    expect(bvh.nodeCount).toBe(1);
    expect(bvh.nodes[7]).toBe(0);
    expect(bvh.triangles.length).toBe(COLLISION_TRIANGLE_FLOATS);
  });
});
