/**
 * A place to stand near a target: a clear line back to it is only asked for
 * when somebody could stand on the target itself.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";

const mockLine = jest.fn((..._args: any[]) => ({ ok: false, code: -1 }));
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
  WalkLineHitCode: { Ok: 1, Creature: -3 },
}));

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
    expect(Math.hypot(spot!.x - center.x, spot!.y - center.y)).toBeLessThan(1);
  });

  it("drops it when a door is on the center, but not for other objects", () => {
    mockStatic.mockReturnValue({ clear: false, blockingObjectId: 7 });
    expect(find(true, [{ id: 7 }])).toBeDefined();
    expect(find(true, [{ id: 8 }])).toBeUndefined();
  });
});
