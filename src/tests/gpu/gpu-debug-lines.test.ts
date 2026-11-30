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

  it("draws translate, rotate and scale handles, highlighting the hovered axis", () => {
    const right = new Vector3(1, 0, 0), up = new Vector3(0, 0, 1);
    const t = new LineBuilder();
    t.transformGizmo({ position: { x: 0, y: 0, z: 0 }, mode: 'translate', axis: 'X' }, 2, right, up);
    // Three axes, two four-line cones each, three plane squares.
    expect(t.count).toBe((3 * (1 + 8) + 3 * 4) * 2);
    expect(Array.from(t.positions.slice(3, 6))).toEqual([1, 0, 0]);
    expect(Array.from(t.colors.slice(0, 3))).toEqual([1, 1, 0]);
    expect(Array.from(t.colors.slice(18 * 3, 18 * 3 + 3))).toEqual([0, 1, 0]);

    const r = new LineBuilder();
    r.transformGizmo({ position: { x: 0, y: 0, z: 0 }, mode: 'rotate' }, 2, right, up);
    expect(r.count).toBe(4 * 48 * 2);

    const s = new LineBuilder();
    s.transformGizmo({ position: { x: 0, y: 0, z: 0 }, mode: 'scale' }, 2, right, up);
    expect(s.count).toBe(3 * (1 + 12) * 2);
  });

  it("turns handles with the object's quaternion", () => {
    const b = new LineBuilder();
    const q = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 };
    b.transformGizmo({ position: { x: 0, y: 0, z: 0 }, quaternion: q, mode: 'scale' }, 2, new Vector3(1, 0, 0), new Vector3(0, 0, 1));
    expect(b.positions[3]).toBeCloseTo(0);
    expect(b.positions[4]).toBeCloseTo(1);
  });

  it("colours a grid's centre lines apart from the rest", () => {
    const b = new LineBuilder();
    b.grid(4, 2, 0x808080, null, 0x00ff00);
    // Lines at -2, 0, 2: the middle pair is green.
    expect(Array.from(b.colors.slice(4 * 3, 4 * 3 + 3))).toEqual([0, 1, 0]);
    expect(b.colors[0]).toBeCloseTo(128 / 255);
  });

  it("draws an arrow as a shaft and a four-line head", () => {
    const b = new LineBuilder();
    b.arrow({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, 1, 0xffffff);
    expect(b.count).toBe(10);
    expect(Array.from(b.positions.slice(3, 6))).toEqual([0, 0, 1]);
    expect(b.positions[3 * 3 + 2]).toBeCloseTo(0.8);
  });
});
