/**
 * hasClearWalkLine: a creature on the line fails it before any walk sampling.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";

const capsuleMock = jest.fn<(...args: unknown[]) => { clear: boolean; blockingCreatureId?: number }>();

jest.mock("@engine/runtime/GameState", () => ({
  GameState: { GameObjectManager: { GetObjectById: (): undefined => undefined }, module: undefined as unknown },
}));
jest.mock("@engine/pathfinding/static-walk-blockers", () => ({
  isStaticWalkClearDetailed: () => ({ clear: true }),
}));
jest.mock("@engine/pathfinding/clipped-line-segment", () => ({
  clippedLineSegmentWalkable: () => ({ ok: true, clearPoint: new Vector3(), clearT: 1 }),
}));
jest.mock("@engine/pathfinding/creature-capsule-clear", () => ({
  isCreatureCapsuleClear: (...args: unknown[]) => capsuleMock(...args),
}));

import { hasClearWalkLine } from "@engine/pathfinding/walk-line-clear";
import type { Area } from "@engine/module/Area";

function makeArea(walkable: (p: Vector3) => boolean) {
  const isPointWalkable = jest.fn(walkable);
  return { area: { walkFaces: [], rooms: [], isPointWalkable } as unknown as Area, isPointWalkable };
}

describe("hasClearWalkLine", () => {
  beforeEach(() => capsuleMock.mockReset());

  it("fails on a creature without sampling the walkmesh", () => {
    capsuleMock.mockReturnValue({ clear: false, blockingCreatureId: 7 });
    const { area, isPointWalkable } = makeArea(() => true);
    expect(hasClearWalkLine(area, new Vector3(0, 0, 0), new Vector3(10, 0, 0))).toBe(false);
    expect(isPointWalkable).not.toHaveBeenCalled();
  });

  it("tests creatures once, with the default personal space when there is no owner", () => {
    capsuleMock.mockReturnValue({ clear: true });
    const { area } = makeArea(() => true);
    expect(hasClearWalkLine(area, new Vector3(0, 0, 0), new Vector3(10, 0, 0))).toBe(true);
    expect(capsuleMock).toHaveBeenCalledTimes(1);
    expect((capsuleMock.mock.calls[0][3] as { crePersonalSpace: number }).crePersonalSpace).toBe(0.5);
  });

  it("still fails a creature-clear line that leaves the walkmesh", () => {
    capsuleMock.mockReturnValue({ clear: true });
    const { area } = makeArea((p) => p.x < 5);
    expect(hasClearWalkLine(area, new Vector3(0, 0, 0), new Vector3(10, 0, 0))).toBe(false);
  });

  it("is false with no area", () => {
    expect(hasClearWalkLine(undefined, new Vector3(), new Vector3(1, 0, 0))).toBe(false);
    expect(capsuleMock).not.toHaveBeenCalled();
  });
});
