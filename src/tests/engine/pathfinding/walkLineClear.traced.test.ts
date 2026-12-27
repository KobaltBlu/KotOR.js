/**
 * A line followed over the walkmesh from face to face is clear however close
 * it runs to a drop and however steep the ground is.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";

let mockTraced = true;
let mockMeshClear = true;
jest.mock("@engine/runtime/GameState", () => ({
  GameState: { GameObjectManager: { GetObjectById: (): undefined => undefined }, module: undefined as unknown },
}));
jest.mock("@engine/pathfinding/staticWalkBlockers", () => ({
  isStaticWalkClearDetailed: () => ({ clear: mockMeshClear }),
}));
jest.mock("@engine/pathfinding/clippedLineSegment", () => ({
  clippedLineSegmentWalkable: () => ({ ok: true, clearPoint: new Vector3(), clearT: 1, minZ: 0, maxZ: 0, traced: mockTraced }),
}));
jest.mock("@engine/pathfinding/creatureCapsuleClear", () => ({
  isCreatureCapsuleClear: () => ({ clear: true }),
}));

import { hasWalkLineClear } from "@engine/pathfinding/walkLineClear";
import type { Area } from "@engine/module/area/Area";

/** Ground north of y = 0 only, climbing 4 m for every metre east. */
const area = {
  walkFaces: [{
    pointInFace2d: (p: Vector3) => p.y >= 0,
    triangle: { closestPointToPoint: (p: Vector3, out: Vector3) => out.set(p.x, p.y, p.x * 4) },
  }],
  rooms: [],
  isPointWalkable: (p: Vector3) => p.y >= 0,
} as unknown as Area;

const clear = (from: Vector3, to: Vector3) => hasWalkLineClear(area, from, to, { personalSpace: 0.4, checkCreatures: false, steps: 4 }).ok;

describe("hasWalkLineClear on a line followed over the walkmesh", () => {
  beforeEach(() => { mockTraced = true; mockMeshClear = true; });

  it("may run along the edge of a drop", () => {
    const line = [new Vector3(0, 0.05, 0), new Vector3(0.4, 0.05, 1.6)] as const;
    expect(clear(...line)).toBe(true);
    mockTraced = false;
    expect(clear(...line)).toBe(false);
  });

  it("may climb any slope", () => {
    const line = [new Vector3(0, 2, 0), new Vector3(8, 2, 32)] as const;
    expect(clear(...line)).toBe(true);
    mockTraced = false;
    expect(clear(...line)).toBe(false);
  });

  it("still stops at anything standing in the way", () => {
    mockMeshClear = false;
    expect(clear(new Vector3(0, 2, 0), new Vector3(8, 2, 32))).toBe(false);
  });
});
