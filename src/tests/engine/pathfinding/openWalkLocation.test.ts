/**
 * A place to stand near a target: a clear line back to it is only asked for
 * when somebody could stand on the target itself.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";

const mockLine = jest.fn((..._args: any[]) => ({ ok: false, code: 0 }));
const mockStatic = jest.fn((..._args: any[]): { clear: boolean; blockingObjectId?: number } => ({ clear: true }));
const mockSafe = jest.fn((..._args: any[]) => true);

jest.mock("@engine/combat/attackRange", () => ({ getPathPersonalSpace: () => 0.5 }));
jest.mock("@engine/pathfinding/safeWalkPoint", () => ({ isSafeWalkPoint: (...args: unknown[]) => mockSafe(...args) }));
jest.mock("@engine/pathfinding/staticWalkBlockers", () => ({ isStaticWalkClearDetailed: (...args: unknown[]) => mockStatic(...args) }));
jest.mock("@engine/pathfinding/visualLos", () => ({ hasVisualLos: () => true }));
jest.mock("@engine/pathfinding/playerVisibility", () => ({ countPlayerVisibility: () => 0 }));
jest.mock("@engine/pathfinding/walkLineClear", () => ({
  getWalkHeightAt: () => 0,
  hasWalkLineClear: (...args: unknown[]) => mockLine(...args),
  WalkLineHitCode: { Fail: 0, Ok: 1, Creature: -3 },
}));

jest.mock("@engine/runtime/GameState", () => ({ GameState: { GameKey: "KOTOR" } }));

import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { findOpenWalkLocation } from "@engine/pathfinding/openWalkLocation";
import type { Area } from "@engine/module/area/Area";

const center = new Vector3(10, 10, 0);

function find(walkable: boolean, doors: { id: number }[] = []): Vector3 | undefined {
  const area = { isPointWalkable: () => walkable, doors } as unknown as Area;
  const out = new Vector3();
  return findOpenWalkLocation(area, center, out, { radius: 3, requireLineOfSight: true }) ? out : undefined;
}

describe("findOpenWalkLocation line back to the center", () => {
  beforeEach(() => {
    mockStatic.mockReturnValue({ clear: true });
    // The center is taken; every point round it is free but has no clear line back.
    mockSafe.mockImplementation((_area: unknown, point: Vector3) => point.x !== center.x || point.y !== center.y);
  });

  it("asks for it when the center can be stood on", () => {
    expect(find(true)).toBeUndefined();
  });

  it("drops it when the center is off the walkmesh", () => {
    const spot = find(false);
    expect(spot).toBeDefined();
    expect(Math.hypot(spot!.x - center.x, spot!.y - center.y)).toBeLessThan(1.5);
  });

  it("drops it when a door is on the center, but not for other objects", () => {
    mockStatic.mockReturnValue({ clear: false, blockingObjectId: 7 });
    expect(find(true, [{ id: 7 }])).toBeDefined();
    expect(find(true, [{ id: 8 }])).toBeUndefined();
  });
});

describe("findOpenWalkLocation rings", () => {
  const search = (radius: number, personalSpace?: number): { x: number; y: number }[] => {
    const tried: { x: number; y: number }[] = [];
    mockSafe.mockImplementation((_area: unknown, point: Vector3) => {
      tried.push({ x: point.x - center.x, y: point.y - center.y });
      return false;
    });
    findOpenWalkLocation({ isPointWalkable: () => true } as unknown as Area, center, new Vector3(), { radius, personalSpace });
    return tried;
  };

  beforeEach(() => {
    mockStatic.mockReturnValue({ clear: true });
    GameState.GameKey = GameEngineType.KOTOR;
  });

  it("starts 1 m out and keeps the rings one personal space apart, inside the radius", () => {
    const sizes = new Set(search(2.5).map((p) => Math.max(Math.abs(p.x), Math.abs(p.y))));
    expect([...sizes]).toEqual([0, 1, 1.5, 2]);
    expect(search(1)).toHaveLength(1);
  });

  it("keeps its tries apart for a creature with next to no personal space", () => {
    expect(search(2, 0.01).length).toBeLessThan(2000);
  });

  it("tries only the center without a radius in K1, and one ring in TSL", () => {
    expect(search(0)).toHaveLength(1);
    GameState.GameKey = GameEngineType.TSL;
    expect(search(0)).toHaveLength(9);
  });

  it("takes a spot left or right of the center whose line back is blocked, but not through a door", () => {
    mockLine.mockReturnValue({ ok: false, code: -1 });
    mockSafe.mockImplementation((_area: unknown, point: Vector3) => point.x !== center.x || point.y !== center.y);
    const spot = find(true);
    expect(spot!.x).toBe(center.x - 1);
    expect(Math.abs(spot!.y - center.y)).toBeLessThan(1);

    mockStatic.mockImplementation((_area: unknown, from: Vector3) => (
      Math.abs(from.x - center.x) < 0.5 ? { clear: true } : { clear: false, blockingObjectId: 7 }
    ));
    expect(find(true, [{ id: 7 }])).toBeUndefined();
  });
});

describe("findOpenWalkLocation beside the walkmesh", () => {
  it("never considers points off the floor", () => {
    const onFloor = (point: Vector3): boolean => point.x > center.x + 1.9;
    mockSafe.mockClear();
    mockSafe.mockReturnValue(true);
    const area = {
      walkFaces: [{}],
      isPointWalkable: onFloor,
    } as unknown as Area;
    const out = new Vector3();
    expect(findOpenWalkLocation(area, center, out, { radius: 5 })).toBe(true);
    expect(onFloor(out)).toBe(true);
    expect(mockSafe.mock.calls.every(([, point]) => onFloor(point as Vector3))).toBe(true);
  });
});
