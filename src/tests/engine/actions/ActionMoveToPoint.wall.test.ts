/**
 * A move does not end within its range while a wall stands between the mover
 * and the goal: it walks on until it is really there.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";

const mockPlotPath = jest.fn();
const mockWalkUpdate = jest.fn();
let mockSafe = true;
let mockClear = true;
const mockSight = jest.fn((..._a: any[]) => mockClear);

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

jest.mock("@engine/pathfinding/walkPath", () => ({
  WalkPathCode: { Ready: 0, Incomplete: 1, Fail: 3 },
  buildWalkPath: (...args: any[]) => {
    const result = mockPlotPath(...args) as { code: number };
    args[2].lastCode = result.code;
    return result;
  },
}));

jest.mock("@engine/pathfinding/creatureWalk", () => ({
  CreatureWalkResult: { OK: 1, ARRIVED: 2, BLOCKED: 3 },
  tickCreatureWalk: (...args: unknown[]) => mockWalkUpdate(...args),
}));

jest.mock("@engine/pathfinding/pathHopsClear", () => ({
  WALKMESH_BLOCK_REPATH_FRAMES: 3,
  isWalkmeshHopBlocked: () => false,
  dropWalkmeshBlockedPathPrefix: () => 0,
  findWalkClearDetour: (): undefined => undefined,
  pathHopsAreWalkClear: () => true,
  isWalkmeshEdgeWalkClear: () => true,
  isWalkmeshLegClear: () => true,
}));

jest.mock("@engine/pathfinding/interAreaPath", () => ({
  beginInterAreaPath: () => {},
}));

jest.mock("@core/utility/BitWise", () => ({
  BitWise: {
    InstanceOfObject: (value: unknown) => typeof value === "object" && value !== null,
    InstanceOf: () => true,
  },
}));

jest.mock("@engine/combat/attackRange", () => ({
  getPathPersonalSpace: () => 0.5,
}));

jest.mock("@engine/pathfinding/openWalkLocation", () => ({
  findOpenWalkLocation: () => false,
}));

jest.mock("@engine/pathfinding/safeStanding", () => ({
  ensureSafeStandingPosition: () => false,
}));

jest.mock("@engine/pathfinding/safeWalkPoint", () => ({
  isSafeWalkPoint: () => mockSafe,
}));

jest.mock("@engine/pathfinding/visualLos", () => ({
  hasVisualLos: (...a: any[]) => mockSight(...a),
}));

jest.mock("@engine/actions/useRange", () => ({
  isInUseRange: () => false,
}));

import { ActionMoveToPoint } from "@engine/actions/ActionMoveToPoint";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { WalkPathCode } from "@engine/pathfinding/walkPath";
import type { Creature } from "@engine/module/creature/Creature";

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

function walker() {
  let path: any;
  return {
    id: 1,
    position: new Vector3(0, 0, 0),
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

function moveTo(owner: Creature, goal: Vector3, range: number) {
  const action = new ActionMoveToPoint();
  action.setOwner(owner);
  action.setParameter(0, ActionParameterType.FLOAT, goal.x);
  action.setParameter(1, ActionParameterType.FLOAT, goal.y);
  action.setParameter(2, ActionParameterType.FLOAT, goal.z);
  action.setParameter(3, ActionParameterType.DWORD, 1);
  action.setParameter(4, ActionParameterType.DWORD, 0x7f000000);
  action.setParameter(5, ActionParameterType.INT, 1);
  action.setParameter(6, ActionParameterType.FLOAT, range);
  return action;
}

describe("ActionMoveToPoint with the goal behind a wall", () => {
  beforeEach(() => {
    mockClear = true;
    mockSight.mockClear();
    mockWalkUpdate.mockReset();
    mockWalkUpdate.mockReturnValue(1);
    mockPlotPath.mockReset();
    mockPlotPath.mockReturnValue({
      code: WalkPathCode.Ready,
      path: makePath([new Vector3(2, 0, 0)]),
    });
  });

  it("ends within range when the way is clear", () => {
    expect(moveTo(walker(), new Vector3(2, 0, 0), 3).update(0.016)).toBe(ActionStatus.COMPLETE);
    expect(mockWalkUpdate).not.toHaveBeenCalled();
  });

  it("an ordered run becomes a walk under a speed limit", () => {
    const owner = walker();
    moveTo(owner, new Vector3(20, 0, 0), 1).update(0.016);
    expect(mockWalkUpdate.mock.calls[0][2]).toBe(true);
    (owner as any).limitMovementSpeed = true;
    mockWalkUpdate.mockClear();
    moveTo(owner, new Vector3(20, 0, 0), 1).update(0.016);
    expect(mockWalkUpdate.mock.calls[0][2]).toBe(false);
  });

  it("walks on when a wall is in the way", () => {
    mockClear = false;
    expect(moveTo(walker(), new Vector3(2, 0, 0), 3).update(0.016)).toBe(ActionStatus.IN_PROGRESS);
    expect(mockWalkUpdate).toHaveBeenCalled();
  });

  it("ends where the path ends when it stops short of the goal", () => {
    mockClear = false;
    mockPlotPath.mockReturnValue({
      code: WalkPathCode.Ready,
      path: makePath([new Vector3(0.7, 0, 0)]),
    });
    const owner = walker();
    const action = moveTo(owner, new Vector3(2, 0, 0), 3);
    expect(action.update(0.016)).toBe(ActionStatus.IN_PROGRESS);
    owner.position.set(0.7, 0, 0);
    expect(action.update(0.016)).toBe(ActionStatus.COMPLETE);
    expect(mockPlotPath).toHaveBeenCalledTimes(1);
  });

  it("gives up when it gets no further", () => {
    mockClear = false;
    mockWalkUpdate.mockReturnValue(3);
    const action = moveTo(walker(), new Vector3(2, 0, 0), 3);
    let ticks = 0;
    while(action.update(0.1) === ActionStatus.IN_PROGRESS && ticks < 100) ticks++;
    expect(ticks).toBeGreaterThan(3);
    expect(ticks).toBeLessThan(100);
  });

  it("does not test the line until the goal is within range", () => {
    moveTo(walker(), new Vector3(2, 0, 0), 1).update(0.016);
    expect(mockSight).not.toHaveBeenCalled();
  });
});
