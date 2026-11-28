import { describe, expect, it } from "@jest/globals";
import { Box3, Matrix4, Sphere, Vector3 } from "@math";
import { LineBuilder } from "@engine/render/gpu/GpuDebugLines";
import { DebugDrawChannel, type DebugDrawEntry } from "@engine/debug/DebugDraw";

describe("LineBuilder", () => {
  it("draws a box as twelve edges", () => {
    const b = new LineBuilder();
    b.box(new Box3(new Vector3(0, 0, 0), new Vector3(1, 2, 3)), 0xff0000);
    expect(b.count).toBe(24);
    expect(Array.from(b.colors.slice(0, 3))).toEqual([1, 0, 0]);
    let maxZ = 0;
    for (let i = 0; i < b.count; i++) maxZ = Math.max(maxZ, b.positions[i * 3 + 2]);
    expect(maxZ).toBe(3);
  });

  it("skips empty boxes and zero spheres", () => {
    const b = new LineBuilder();
    b.box(new Box3(), 0xffffff);
    b.sphere(new Sphere(new Vector3(), 0), 0xffffff);
    expect(b.count).toBe(0);
  });

  it("transforms lines by their matrix and keeps per-vertex colours", () => {
    const b = new LineBuilder();
    b.lines({ positions: [0, 0, 0, 1, 0, 0], colors: [0, 1, 0, 0, 0, 1], color: 0xffffff, matrix: new Matrix4().makeTranslation(5, 0, 0) });
    expect(Array.from(b.positions.slice(0, 6))).toEqual([5, 0, 0, 6, 0, 0]);
    expect(Array.from(b.colors.slice(3, 6))).toEqual([0, 0, 1]);
  });

  it("outlines polygons and grows past its initial capacity", () => {
    const b = new LineBuilder();
    const entry = { kind: 'polygon', id: 'p', channel: DebugDrawChannel.TRIGGERS, visible: true, revision: 0, points: [new Vector3(0, 0, 0), new Vector3(1, 0, 0), new Vector3(1, 1, 0)], color: 0xffffff, opacity: 1 } as DebugDrawEntry;
    b.entry(entry);
    expect(b.count).toBe(6);
    b.grid(100, 1000, 0x808080);
    expect(b.count).toBe(6 + 1001 * 4);
    expect(b.positions.length).toBeGreaterThanOrEqual(b.count * 3);
  });

  it("draws a frustum's twelve edges and a four-line cone from the eye", () => {
    const b = new LineBuilder();
    b.frustum(new Matrix4(), { x: 0, y: 0, z: 5 }, 0xffaa00, 0xff0000);
    expect(b.count).toBe(32);
    // The identity clip space spans the unit cube.
    expect(Array.from(b.positions.slice(0, 3))).toEqual([-1, -1, -1]);
    expect(Array.from(b.positions.slice(24 * 3, 24 * 3 + 3))).toEqual([0, 0, 5]);
  });

  it("draws three axes with a ring at each end", () => {
    const b = new LineBuilder();
    b.axes(new Vector3(), 1, new Vector3(1, 0, 0), new Vector3(0, 0, 1));
    expect(b.count).toBe(3 * (1 + 16 + 16) * 2);
    expect(Array.from(b.positions.slice(3, 6))).toEqual([1, 0, 0]);
  });
});
