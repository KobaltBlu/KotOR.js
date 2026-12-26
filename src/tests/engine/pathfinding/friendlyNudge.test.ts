/**
 * Pushing friends out of the way.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";

const mockParty: any[] = [];
const mockGameState: any = {
  GameKey: "KOTOR",
  PartyManager: { party: mockParty, FindFollowPath: jest.fn() },
  ActionFactory: {
    ActionMoveToPoint: class {
      kind = "move";
      params: number[] = [];
      setParameter(i: number, _t: number, v: number){ this.params[i] = v; }
    },
  },
};
jest.mock("@engine/runtime/GameState", () => ({ GameState: mockGameState }));
jest.mock("@engine/pathfinding/driveStepClear", () => ({
  probeDriveStepClear: (...a: any[]) => mockWorld().solidLine(...(a as [any, any, any, any])),
}));
jest.mock("@engine/pathfinding/openWalkLocation", () => ({
  findOpenWalkLocation: (...a: any[]) => mockWorld().openSpot(...(a as [any, any, any, any])),
}));
jest.mock("@engine/combat/attackRange", () => ({
  getPathPersonalSpace: () => 0.4,
  getCreaturePersonalSpace: () => 0.4,
}));

function mockWorld(): typeof import("./pathingHarness") {
  return jest.requireActual("./pathingHarness") as typeof import("./pathingHarness");
}

import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { ActionType } from "@core/enums/actions/ActionType";
import { nudgeFriendlyCreatures } from "@engine/pathfinding/friendlyNudge";
import { makeArea, makeCreature } from "./pathingHarness";

const AHEAD = new Vector3(0, 4, 0);

beforeEach(() => {
  mockParty.length = 0;
  mockGameState.GameKey = GameEngineType.KOTOR;
  mockGameState.PartyManager.FindFollowPath.mockClear();
});

describe("nudgeFriendlyCreatures", () => {
  it("puts an idle friend beside the line of travel in K1", () => {
    const area = makeArea();
    const mover = makeCreature(area, 1, 0, 0);
    const other = makeCreature(area, 2, 0.1, 2);
    expect(nudgeFriendlyCreatures(mover, other, AHEAD, mover.position)).toBe(true);
    expect(other.position.x).toBeCloseTo(0.9);
    expect(other.position.y).toBeCloseTo(2);
  });

  it("has it run there in TSL", () => {
    mockGameState.GameKey = GameEngineType.TSL;
    const area = makeArea();
    const mover = makeCreature(area, 1, 0, 0);
    const other = makeCreature(area, 2, 0.1, 2);
    expect(nudgeFriendlyCreatures(mover, other, AHEAD, mover.position)).toBe(true);
    expect(other.position.x).toBeCloseTo(0.1);
    const [move] = other.actionQueue as unknown as any[];
    expect(move.kind).toBe("move");
    expect(move.params[0]).toBeCloseTo(0.9);
    expect(move.params[1]).toBeCloseTo(2);
    expect(move.params[5]).toBe(1);
  });

  it("pushes to the side however short the mover's step is", () => {
    const area = makeArea();
    const mover = makeCreature(area, 1, 0, 0);
    const other = makeCreature(area, 2, 0.1, 0.8);
    expect(nudgeFriendlyCreatures(mover, other, new Vector3(0, 0.1, 0), mover.position)).toBe(true);
    expect(other.position.x).toBeCloseTo(0.9);
    expect(other.position.y).toBeCloseTo(0.8);
    expect(mover.position.toArray()).toEqual([0, 0, 0]);
  });

  it("lets TSL's leader through its companions, but not K1's", () => {
    const area = makeArea();
    const leader = makeCreature(area, 1, 0, 0);
    const companion = makeCreature(area, 2, 0.1, 2);
    companion.actionQueue.push({ type: ActionType.ActionFollowLeader } as any);
    mockParty.push(leader, companion);
    expect(nudgeFriendlyCreatures(leader, companion, AHEAD, leader.position)).toBe(false);

    mockGameState.GameKey = GameEngineType.TSL;
    expect(nudgeFriendlyCreatures(leader, companion, AHEAD, leader.position)).toBe(true);
    expect((companion.actionQueue as unknown as any[]).map((a) => a.kind)).toEqual(["move"]);
    // Already on its way: no second order.
    companion.actionQueue.splice(0, 1, { type: ActionType.ActionMoveToPoint } as any);
    expect(nudgeFriendlyCreatures(leader, companion, AHEAD, leader.position)).toBe(true);
    expect(companion.actionQueue).toHaveLength(1);
    // Companions still push nobody.
    expect(nudgeFriendlyCreatures(companion, leader, AHEAD, companion.position)).toBe(false);
  });

  it("puts it behind the mover when the spot beside it is behind a wall", () => {
    const area = makeArea([
      { minX: 0.6, maxX: 0.8, minY: -9, maxY: 9 },
      { minX: -0.8, maxX: -0.6, minY: -9, maxY: 9 },
    ]);
    const mover = makeCreature(area, 1, 0, 1.5);
    const other = makeCreature(area, 2, 0, 2.4);
    expect(nudgeFriendlyCreatures(mover, other, new Vector3(0, 2.4, 0), mover.position)).toBe(true);
    expect(other.position.y).toBeLessThan(1.5);
    expect(mockGameState.PartyManager.FindFollowPath).toHaveBeenCalledWith(other);
  });

  it("leaves it where it is when there's no safe spot at all", () => {
    const area = makeArea([{ minX: -99, maxX: 99, minY: -99, maxY: 99 }]);
    const mover = makeCreature(area, 1, 0, 0);
    const other = makeCreature(area, 2, 0.1, 2);
    expect(nudgeFriendlyCreatures(mover, other, AHEAD, mover.position)).toBe(false);
    expect(other.position.y).toBe(2);
  });
});
