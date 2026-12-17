/**
 * A move whose goal is under 0.1 m away is not walked: the mover is placed on
 * the goal when that spot is safe, and the move ends either way.
 *
 * kas_m24aa: Jolee, a few centimetres inside melee range of a katarn, was
 * given a 6 cm back-off move. The move ended without moving him, the attack
 * found him still too close and backed off again, every frame, and the
 * scripted fight never finished.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";

const mockPlotPath = jest.fn();
const mockWalkUpdate = jest.fn();
let mockSafe = true;

jest.mock("@engine/render/odyssey", () => ({
  OdysseyModel3D: class {},
  OdysseyObject3D: class {},
  OdysseyLight3D: class {},
}));

jest.mock("@engine/runtime/GameState", () => ({
  GameState: {
    module: { area: { id: 1 } },
    ActionFactory: {},
    GameObjectManager: { GetObjectById: (): undefined => undefined },
    PartyManager: { party: [] as any[] },
  },
}));

jest.mock("@engine/pathfinding/build-walk-path", () => ({
  WalkPathCode: { Ready: 0, Incomplete: 1, Fail: 3 },
  buildWalkPath: (...args: unknown[]) => mockPlotPath(...args),
}));

jest.mock("@engine/pathfinding/tick-creature-walk", () => ({
  CreatureWalkResult: { OK: 1, ARRIVED: 2, BLOCKED: 3 },
  tickCreatureWalk: (...args: unknown[]) => mockWalkUpdate(...args),
}));

jest.mock("@engine/pathfinding/path-hops-clear", () => ({
  WALKMESH_BLOCK_REPATH_FRAMES: 3,
  isWalkmeshHopBlocked: () => false,
  dropWalkmeshBlockedPathPrefix: () => 0,
  findWalkClearDetour: (): undefined => undefined,
  pathHopsAreWalkClear: () => true,
  isWalkmeshEdgeWalkClear: () => true,
  isWalkmeshLegClear: () => true,
}));

jest.mock("@engine/pathfinding/inter-area-path", () => ({
  beginInterAreaPath: () => {},
}));

jest.mock("@core/utility/BitWise", () => ({
  BitWise: {
    InstanceOfObject: (value: unknown) => typeof value === "object" && value !== null,
    InstanceOf: () => true,
  },
}));

jest.mock("@engine/combat/attack-range", () => ({
  getPathPersonalSpace: () => 0.5,
}));

jest.mock("@engine/pathfinding/open-walk-location", () => ({
  findOpenWalkLocation: () => false,
}));

jest.mock("@engine/pathfinding/ensure-safe-standing", () => ({
  ensureSafeStandingPosition: () => false,
}));

jest.mock("@engine/pathfinding/safe-walk-point", () => ({
  isSafeWalkPoint: () => mockSafe,
}));

jest.mock("@engine/actions/use-range", () => ({
  isInUseRange: () => false,
}));

import { ActionMoveToPoint } from "@engine/actions/ActionMoveToPoint";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { WalkPathCode } from "@engine/pathfinding/build-walk-path";
import type { Creature } from "@engine/module/Creature";

function makePath(points: Vector3[]) {
  return {
    points: points.map((v) => ({ vector: v.clone() })),
    fixWalkEdges: () => {},
    setColor: () => {},
    realtime: false,
    timer: 20,
    pop() { return this.points.shift(); },
  };
}

function jolee() {
  let path: any;
  return {
    id: 1,
    position: new Vector3(76.9958, 231.562, 6.028),
    rotation: { z: 1.5 },
    area: {
      id: 1,
      doors: [] as any[],
      getNearestWalkablePoint: (p: Vector3) => p.clone(),
      isPointWalkable: () => true,
    },
    actionQueue: { addFront: jest.fn() },
    helperColor: 0,
    setComputedPath: (p: unknown) => { path = p; },
    getComputedPath: () => path,
    clearLocomotionState: jest.fn(),
    setFacing: jest.fn(),
    setAnimationState: jest.fn(),
    getWalkSpeed: () => 1.7,
    getRunSpeed: () => 5.4,
    walk: false,
    force: 0,
    speed: 0,
    walkSpeedFactor: 0,
    pathBlockFailCount: 0,
    blockingTimer: 0,
  } as unknown as Creature;
}

/** The back-off move the attack queues: range 0, no target object. */
function moveTo(owner: Creature, goal: Vector3) {
  const action = new ActionMoveToPoint();
  action.setOwner(owner);
  action.setParameter(0, ActionParameterType.FLOAT, goal.x);
  action.setParameter(1, ActionParameterType.FLOAT, goal.y);
  action.setParameter(2, ActionParameterType.FLOAT, goal.z);
  action.setParameter(3, ActionParameterType.DWORD, 1);
  action.setParameter(4, ActionParameterType.DWORD, 0x7f000000);
  action.setParameter(5, ActionParameterType.INT, 1);
  action.setParameter(6, ActionParameterType.FLOAT, 0);
  return action;
}

describe("ActionMoveToPoint with a goal under 0.1 m away", () => {
  beforeEach(() => {
    mockSafe = true;
    mockWalkUpdate.mockReset();
    mockWalkUpdate.mockReturnValue(1);
    mockPlotPath.mockReset();
    mockPlotPath.mockImplementation((info: any) => ({
      code: WalkPathCode.Ready,
      path: makePath([info?.end ?? new Vector3()]),
    }));
  });

  it("places the mover on the goal and completes", () => {
    const owner = jolee();
    const goal = new Vector3(77.0494, 231.5875, 6.028);

    expect(moveTo(owner, goal).update(1 / 60)).toBe(ActionStatus.COMPLETE);
    expect(owner.position.distanceTo(goal)).toBeLessThan(1e-6);
    expect(mockPlotPath).not.toHaveBeenCalled();
  });

  it("completes without moving when the goal is not safe to stand on", () => {
    mockSafe = false;
    const owner = jolee();
    const start = owner.position.clone();

    expect(moveTo(owner, new Vector3(77.0494, 231.5875, 6.028)).update(1 / 60)).toBe(ActionStatus.COMPLETE);
    expect(owner.position.distanceTo(start)).toBeLessThan(1e-6);
  });

  it("walks a short back-off planned as a two-point path instead of calling it arrived", () => {
    const owner = jolee();
    owner.position.set(75.484, 232.073, 6.03);
    const goal = new Vector3(75.436, 231.604, 6.03);
    mockPlotPath.mockImplementation(() => ({
      code: WalkPathCode.Ready,
      path: makePath([owner.position.clone(), goal]),
    }));

    expect(moveTo(owner, goal).update(1 / 60)).toBe(ActionStatus.IN_PROGRESS);
    expect(mockWalkUpdate).toHaveBeenCalled();
  });

  it("still walks to a goal 0.1 m or further away", () => {
    const owner = jolee();
    const start = owner.position.clone();
    const status = moveTo(owner, new Vector3(77.5, 231.562, 6.028)).update(1 / 60);

    expect(status).toBe(ActionStatus.IN_PROGRESS);
    expect(owner.position.distanceTo(start)).toBeLessThan(1e-6);
    expect(mockWalkUpdate).toHaveBeenCalled();
  });
});
