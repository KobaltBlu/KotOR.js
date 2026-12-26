/**
 * Checks on planning a walk: the grid search and whether a point can be reached.
 *
 * Run: `npm run test:pathing`
 *
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";

const mockGameState = {
  GameObjectManager: { GetObjectById: (): undefined => undefined },
  module: undefined as undefined,
  GameKey: "KOTOR",
};

jest.mock("@engine/runtime/GameState", () => ({ GameState: mockGameState }));

const mockTestDirectLine = jest.fn((..._args: any[]) => ({
  ok: true,
  code: 1,
  clearPoint: new Vector3(),
  clearT: 1,
}));

jest.mock("@engine/pathfinding/walkLineClear", () => ({
  hasWalkLineClear: (...args: unknown[]) => mockTestDirectLine(...(args as Parameters<typeof mockTestDirectLine>)),
  WalkLineHitCode: {
    Ok: 1,
    Fail: 0,
    NonWalk: -1,
    DetailedBlock: -2,
    Creature: -3,
  },
  hasClearWalkLine: (
    area: { isPointWalkable?: (p: Vector3) => boolean },
    a: Vector3,
    b: Vector3
  ) => {
    const steps = 10;
    for(let i = 1; i <= steps; i++){
      const t = i / steps;
      const p = new Vector3(
        a.x + (b.x - a.x) * t,
        a.y + (b.y - a.y) * t,
        0
      );
      if(area?.isPointWalkable && !area.isPointWalkable(p)) return false;
    }
    return true;
  },
}));

jest.mock("@engine/combat/attackRange", () => ({
  getPathPersonalSpace: () => 0.5,
  getCreaturePersonalSpace: () => 0.5,
}));

jest.mock("@engine/pathfinding/smoothNodeSelection", () => ({
  smoothSelection: (_a: unknown, world: Vector3[]) => world,
}));

jest.mock("@engine/pathfinding/pathPointCreatureDetour", () => ({
  getPathStepTolerance: () => 2,
}));

jest.mock("@engine/actions/useRange", () => ({
  isInUseRange: () => false,
}));

import { buildGridPath } from "@engine/pathfinding/gridPath";
import { canPathToPoint } from "@engine/pathfinding/pathReachability";
import { WalkPathCode } from "@engine/pathfinding/walkPath";
import type { Area } from "@engine/module/area/Area";
import type { Creature } from "@engine/module/creature/Creature";

function makeOpenArea(wall?: { minX: number; maxX: number; minY: number; maxY: number }): Area {
  return {
    id: 1, rooms: [], creatures: [], doors: [], placeables: [],
    isPointWalkable: (p: Vector3) =>
      !wall || !(p.x > wall.minX && p.x < wall.maxX && p.y > wall.minY && p.y < wall.maxY),
    getNearestWalkablePoint: (p: Vector3) => p.clone(),
  } as unknown as Area;
}

const buildWalkPathMock = jest.fn();
jest.mock("@engine/pathfinding/walkPath", () => ({
  WalkPathCode: { Incomplete: 1, Ready: 2, Fail: 3 },
  buildWalkPath: (...args: unknown[]) => buildWalkPathMock(...args),
}));

describe("Pathing checkpoints — Plot / Grid / Check", () => {
  beforeEach(() => {
    mockTestDirectLine.mockReset();
    mockTestDirectLine.mockImplementation(() => ({
      ok: true,
      code: 1,
      clearPoint: new Vector3(),
      clearT: 1,
    }));
    buildWalkPathMock.mockReset();
  });

  it("CP-GRID: empty-PTH L-corridor finds a detouring path", () => {
    const area = makeOpenArea({ minX: 1.5, maxX: 3.5, minY: -0.75, maxY: 0.75 });
    const path = buildGridPath(
      area,
      new Vector3(0, 0, 0),
      new Vector3(5, 0, 0),
      { personalSpace: 0.5, maxLateral: 16 }
    );
    expect(path).toBeDefined();
    expect(path!.length).toBeGreaterThanOrEqual(2);
    const maxAbsY = path!.reduce((m, p) => Math.max(m, Math.abs(p.y)), 0);
    expect(maxAbsY).toBeGreaterThan(0.4);
  });

  it("CP-GRID: unreachable dest returns undefined", () => {
    const area = makeOpenArea();
    (area as { isPointWalkable: (p: Vector3) => boolean }).isPointWalkable =
      (p) => Math.hypot(p.x, p.y) < 0.2;
    const path = buildGridPath(
      area,
      new Vector3(0, 0, 0),
      new Vector3(10, 0, 0),
      { personalSpace: 0.5, maxLateral: 4 }
    );
    expect(path).toBeUndefined();
  });

  it("CP-CHECK: canPathTo treats Incomplete and Ready as traversable", () => {
    const creature = { position: new Vector3(), area: makeOpenArea() } as unknown as Creature;
    buildWalkPathMock.mockReturnValue({ code: WalkPathCode.Incomplete });
    expect(canPathToPoint(creature, new Vector3(5, 0, 0))).toBe(true);
    buildWalkPathMock.mockReturnValue({ code: WalkPathCode.Ready });
    expect(canPathToPoint(creature, new Vector3(5, 0, 0))).toBe(true);
    buildWalkPathMock.mockReturnValue({ code: WalkPathCode.Fail });
    expect(canPathToPoint(creature, new Vector3(5, 0, 0))).toBe(false);
  });
});
