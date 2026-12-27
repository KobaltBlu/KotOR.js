/**
 * The follow order itself; how a follower moves is in partyFollowStateMachine.test.ts.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";

const mockParty: any[] = [];
const mockGameState: any = {
  Mode: 1, SOLOMODE: false, GameObjectManager: { GetObjectById: (id: number) => ({ id }) },
  PartyManager: { party: mockParty, WaitForPath: jest.fn() },
};
const mockStep = jest.fn();
jest.mock("@engine/runtime/GameState", () => ({ GameState: mockGameState }));
jest.mock("@engine/pathfinding/partyFollowStateMachine", () => ({
  stepPartyFollow: (...a: unknown[]) => mockStep(...a),
}));

import { ActionFollowLeader } from "@engine/actions/ActionFollowLeader";
import { ActionCheckMoveToFollowRadius } from "@engine/actions/ActionCheckPath";
import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { EngineMode } from "@engine/enums/engine/EngineMode";

function creature(id: number): any {
  return {
    id,
    objectType: GameObjectType.Creature,
    position: new Vector3(),
    area: { id: 5 },
    speed: 3,
    setComputedPath: jest.fn(),
    clearLocomotionAnimation: jest.fn(),
    isDead: () => false,
  };
}

const leader = creature(1), first = creature(2), second = creature(3);

beforeEach(() => {
  mockParty.splice(0, mockParty.length, leader, first, second);
  mockGameState.Mode = EngineMode.INGAME;
  mockGameState.SOLOMODE = false;
  mockStep.mockClear();
  mockGameState.PartyManager.WaitForPath.mockClear();
});

describe("ActionFollowLeader", () => {
  function run(owner: any){
    const action = new ActionFollowLeader();
    action.setOwner(owner);
    return action.update(0.1);
  }

  it("follows with the data of the owner's party slot, and never ends by itself", () => {
    expect(run(second)).toBe(ActionStatus.IN_PROGRESS);
    expect(mockStep).toHaveBeenCalledWith(second, leader, 2, 0.1);
  });

  it("ends for the leader itself and in solo mode, standing still", () => {
    expect(run(leader)).toBe(ActionStatus.COMPLETE);
    mockGameState.SOLOMODE = true;
    first.speed = 3;
    expect(run(first)).toBe(ActionStatus.COMPLETE);
    expect(first.speed).toBe(0);
    expect(mockStep).not.toHaveBeenCalled();
  });
});

describe("ActionCheckMoveToFollowRadius", () => {
  function run(x: number, areaId = 5){
    const action = new ActionCheckMoveToFollowRadius();
    action.setOwner(first);
    [x, 0, 0].forEach((v, i) => action.setParameter(i, ActionParameterType.FLOAT, v));
    action.setParameter(3, ActionParameterType.DWORD, areaId);
    action.setParameter(6, ActionParameterType.FLOAT, 0.5);
    return action.update(0.1);
  }

  it("lets a follower that got there go on", () => {
    expect(run(0.5)).toBe(ActionStatus.COMPLETE);
    expect(mockGameState.PartyManager.WaitForPath).not.toHaveBeenCalled();
  });

  it("has one that didn't, or is in another area, wait for the trail again", () => {
    expect(run(0.6)).toBe(ActionStatus.COMPLETE);
    expect(run(0, 6)).toBe(ActionStatus.COMPLETE);
    expect(mockGameState.PartyManager.WaitForPath).toHaveBeenCalledTimes(2);
  });
});
