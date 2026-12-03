/**
 * A path hop through a closed door the walker can open is clear: the PTH graph
 * keeps that edge, and the walker opens the door when it gets there. Rejecting
 * the hop failed every plan into a room behind a closed door (TSL 101PER
 * medbay console from the corridor). Locked or static doors still block.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";
import { GameObjectType } from "@core/enums/module/GameObjectType";

const mockHasWalkLineClear = jest.fn();
const objects = new Map<number, any>();

jest.mock("@engine/runtime/GameState", () => ({
  GameState: {
    GameObjectManager: { GetObjectById: (id: number) => objects.get(id) },
  },
}));

jest.mock("@engine/pathfinding/walk-line-clear", () => ({
  WalkLineHitCode: { Fail: 0, Ok: 1, NonWalk: -1, DetailedBlock: -2, Creature: -3 },
  hasWalkLineClear: (...args: unknown[]) => mockHasWalkLineClear(...args),
}));

jest.mock("@engine/combat/attack-range", () => ({
  getPathPersonalSpace: () => 0.35,
  getCreaturePersonalSpace: () => 0.35,
}));

import { isWalkmeshEdgeWalkClear } from "@engine/pathfinding/path-hops-clear";

const DOOR = GameObjectType.GameObject | GameObjectType.Door;

function blockedBy(id: number){
  mockHasWalkLineClear.mockReturnValue({
    ok: false,
    code: -2,
    clearT: 0,
    clearPoint: new Vector3(),
    blockingObjectId: id,
  });
}

describe("isWalkmeshEdgeWalkClear through a door", () => {
  beforeEach(() => {
    mockHasWalkLineClear.mockReset();
    objects.clear();
  });

  it("is clear through a closed, unlocked door", () => {
    objects.set(1, { id: 1, objectType: DOOR, locked: false, static: false, isOpen: () => false });
    blockedBy(1);
    expect(isWalkmeshEdgeWalkClear({} as any, new Vector3(), new Vector3(1, 0, 0))).toBe(true);
  });

  it("is blocked by a closed, locked door", () => {
    objects.set(2, { id: 2, objectType: DOOR, locked: true, static: false, isOpen: () => false });
    blockedBy(2);
    expect(isWalkmeshEdgeWalkClear({} as any, new Vector3(), new Vector3(1, 0, 0))).toBe(false);
  });

  it("is blocked by a static door", () => {
    objects.set(3, { id: 3, objectType: DOOR, locked: false, static: true, isOpen: () => false });
    blockedBy(3);
    expect(isWalkmeshEdgeWalkClear({} as any, new Vector3(), new Vector3(1, 0, 0))).toBe(false);
  });

  it("is blocked by a placeable", () => {
    objects.set(4, { id: 4, objectType: GameObjectType.GameObject | GameObjectType.Placeable });
    blockedBy(4);
    expect(isWalkmeshEdgeWalkClear({} as any, new Vector3(), new Vector3(1, 0, 0))).toBe(false);
  });
});
