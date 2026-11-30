import { afterEach, describe, expect, it } from "@jest/globals";
import { Matrix4, Sphere, Vector3 } from "@math";
import { DebugDraw, DebugDrawChannel } from "@engine/debug/DebugDraw";
import { debugSolidMarkers, isDebugSolid } from "@engine/render/gpu/GpuDebugSolids";

describe("DebugDraw solids on WebGPU", () => {
  afterEach(() => {
    DebugDraw.clearChannel(DebugDrawChannel.TRIGGERS);
    DebugDraw.clearChannel(DebugDrawChannel.COLLISION);
  });

  const all = () => true;

  it("fills a trigger polygon from both sides with its colour and opacity", () => {
    const square = [new Vector3(0, 0, 1), new Vector3(2, 0, 1), new Vector3(2, 2, 1), new Vector3(0, 2, 1)];
    DebugDraw.polygon("trig", DebugDrawChannel.TRIGGERS, square, 0xff00ff, 0.5);
    const [marker] = debugSolidMarkers(DebugDraw.all(), all);
    expect(marker.doubleSided).toBe(true);
    expect(marker.pickable).toBe(false);
    expect(marker.color).toBe(0xff00ff);
    expect(marker.opacity).toBe(0.5);
    const shape = marker.shape as unknown as { kind: string; positions: Float32Array; index: number[] };
    expect(shape.kind).toBe("mesh");
    expect(Array.from(shape.positions)).toEqual([0, 0, 1, 2, 0, 1, 2, 2, 1, 0, 2, 1]);
    expect(shape.index).toHaveLength(6);
  });

  it("renames the polygon geometry when the entry is edited", () => {
    const tri = [new Vector3(0, 0, 0), new Vector3(1, 0, 0), new Vector3(0, 1, 0)];
    DebugDraw.polygon("trig", DebugDrawChannel.TRIGGERS, tri, 0xffffff);
    const before = (debugSolidMarkers(DebugDraw.all(), all)[0].shape as { id: string }).id;
    DebugDraw.polygon("trig", DebugDrawChannel.TRIGGERS, [...tri, new Vector3(-1, 1, 0)], 0xffffff);
    const after = (debugSolidMarkers(DebugDraw.all(), all)[0].shape as { id: string }).id;
    expect(after).not.toBe(before);
  });

  it("scales a unit sphere to the collision sphere, under the entry matrix", () => {
    const matrix = new Matrix4().makeTranslation(10, 0, 0);
    DebugDraw.sphere("col", DebugDrawChannel.COLLISION, new Sphere(new Vector3(1, 2, 3), 0.5), 0x00ff00, 1, { matrix });
    const [marker] = debugSolidMarkers(DebugDraw.all(), all);
    expect(marker.shape).toBeUndefined();
    const e = Array.from(marker.matrix!);
    expect([e[0], e[5], e[10]]).toEqual([0.5, 0.5, 0.5]);
    expect([e[12], e[13], e[14]]).toEqual([11, 2, 3]);
  });

  it("skips hidden entries, hidden channels and line primitives", () => {
    const tri = [new Vector3(0, 0, 0), new Vector3(1, 0, 0), new Vector3(0, 1, 0)];
    DebugDraw.polygon("trig", DebugDrawChannel.TRIGGERS, tri, 0xffffff);
    DebugDraw.sphere("col", DebugDrawChannel.COLLISION, new Sphere(new Vector3(), 1), 0xffffff);
    const onlyTriggers = debugSolidMarkers(DebugDraw.all(), (c) => c === DebugDrawChannel.TRIGGERS);
    expect(onlyTriggers.map((m) => m.key)).toEqual(["trig"]);
    expect(isDebugSolid({ kind: "lines" } as never)).toBe(false);
  });
});
