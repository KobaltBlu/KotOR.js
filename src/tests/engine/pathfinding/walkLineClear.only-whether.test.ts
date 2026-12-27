/**
 * A caller that only asks whether a line is clear gets the same answer
 * without the work of finding how far a blocked one goes.
 * @jest-environment node
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";

jest.mock("@engine/runtime/GameState", () => ({
  GameState: { GameObjectManager: { GetObjectById: (): undefined => undefined }, module: undefined as unknown },
}));
const mockStatic = jest.fn((_area: unknown, _from: unknown, to: { x: number }) => ({ clear: to.x < 6 }));
jest.mock("@engine/pathfinding/staticWalkBlockers", () => ({
  isStaticWalkClearDetailed: (area: unknown, from: unknown, to: { x: number }) => mockStatic(area, from, to),
}));
jest.mock("@engine/pathfinding/clippedLineSegment", () => ({
  clippedLineSegmentWalkable: () => ({ ok: true, clearPoint: new Vector3(), clearT: 1, minZ: 0, maxZ: 0, traced: true }),
}));

import { hasWalkLineClear } from "@engine/pathfinding/walkLineClear";

const height = jest.fn((p: Vector3, out: Vector3) => out.set(p.x, p.y, 0));
const area: any = {
  walkFaces: [{ pointInFace2d: (p: Vector3) => p.x < 4 || p.x > 4.5, triangle: { closestPointToPoint: height } }],
  rooms: [],
  isPointWalkable: (p: Vector3) => p.x < 4 || p.x > 4.5,
};
const line = (x: number, onlyWhetherClear: boolean) => {
  mockStatic.mockClear();
  height.mockClear();
  const { ok, code } = hasWalkLineClear(area, new Vector3(0, 0, 0), new Vector3(x, 0, 0), { personalSpace: 0.4, checkCreatures: false, onlyWhetherClear });
  return { answer: { ok, code }, looks: mockStatic.mock.calls.length + height.mock.calls.length };
};

describe("hasWalkLineClear asked only whether a line is clear", () => {
  // Clear, stopped by a gap in the floor, and stopped by something standing there.
  it.each([3, 5, 8])("answers the same for a line of %d metres, with one look", (x) => {
    const full = line(x, false);
    const short = line(x, true);
    expect(short.answer).toEqual(full.answer);
    expect(short.looks).toBe(1);
    expect(full.looks).toBeGreaterThan(5);
  });
});
