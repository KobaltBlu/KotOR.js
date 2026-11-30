/**
 * @jest-environment node
 *
 * DebugDraw is a renderer-free store of debug primitives; the WebGPU views
 * read its entries each frame.
 */
import { afterEach, describe, expect, it } from "@jest/globals";
import { Box3, Sphere } from "@math";
import { DebugDraw, DebugDrawChannel } from "@engine/debug/DebugDraw";

afterEach(() => {
  DebugDraw.clear();
});

describe("DebugDraw store", () => {
  it("re-putting an id keeps the entry and bumps its revision", () => {
    const first = DebugDraw.lines("a", DebugDrawChannel.PATHS, new Float32Array(6));
    const storeRevision = DebugDraw.revision;
    const second = DebugDraw.lines("a", DebugDrawChannel.PATHS, new Float32Array(12));
    expect(second).toBe(first);
    expect(second.revision).toBe(1);
    expect(second.positions).toHaveLength(12);
    // Updating in place is not a structural change.
    expect(DebugDraw.revision).toBe(storeRevision);
  });

  it("touch, visibility, remove and clearChannel", () => {
    const entry = DebugDraw.box("b", DebugDrawChannel.COLLISION, new Box3(), 0xff0000, { visible: false });
    expect(DebugDraw.isVisible("b")).toBe(false);
    DebugDraw.setVisible("b", true);
    expect(DebugDraw.isVisible("b")).toBe(true);
    DebugDraw.touch("b");
    expect(entry.revision).toBe(1);

    DebugDraw.sphere("s", DebugDrawChannel.COLLISION, new Sphere(), 0x00ff00);
    DebugDraw.lines("p", DebugDrawChannel.PATHS, new Float32Array(6));
    DebugDraw.clearChannel(DebugDrawChannel.COLLISION);
    expect(DebugDraw.has("b")).toBe(false);
    expect(DebugDraw.has("s")).toBe(false);
    expect(DebugDraw.has("p")).toBe(true);

    DebugDraw.remove("p");
    expect([...DebugDraw.all()]).toHaveLength(0);
  });

  it("newId is unique per call", () => {
    expect(DebugDraw.newId("x")).not.toBe(DebugDraw.newId("x"));
  });
});
