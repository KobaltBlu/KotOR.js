/**
 * A mover whose step runs into a door that is still swinging open stands in
 * its pause pose until the door has opened, then walks on. It does not keep
 * running in place against the door, and it does not take a stall detour
 * away from it (end_m01aa: Trask ran into end_door01 mid-open, slid against
 * it, then sprinted back the way he came before turning around again).
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";

const mockPlotPath = jest.fn();
const mockWalkUpdate = jest.fn();
const mockFindWalkClearDetour = jest.fn(() => undefined);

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
  findWalkClearDetour: (...args: unknown[]) => mockFindWalkClearDetour(...(args as Parameters<typeof mockFindWalkClearDetour>)),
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
  isSafeWalkPoint: () => true,
}));

jest.mock("@engine/actions/use-range", () => ({
  isInUseRange: () => false,
}));

import { ActionMoveToPoint } from "@engine/actions/ActionMoveToPoint";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import { ModuleDoorOpenState } from "@core/enums/module/ModuleDoorOpenState";
import { WalkPathCode } from "@engine/pathfinding/build-walk-path";
import type { Creature } from "@engine/module/Creature";

const BLOCKED = 3;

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

/** end_door01 swinging open: closed until its open animation finishes. */
function openingDoor() {
  const door: any = {
    position: new Vector3(21.12, 20.71, 0),
    openState: ModuleDoorOpenState.CLOSED,
    alsoOpenState: ModuleDoorOpenState.OPEN2,
    actionQueue: [],
    isOpen: () => door.openState === ModuleDoorOpenState.OPEN2,
  };
  return door;
}

function trask(door: any) {
  let path: any;
  return {
    id: 1,
    position: new Vector3(21.85, 21.05, 0),
    rotation: { z: 1.5 },
    area: {
      id: 1,
      doors: [door],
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
    speed: 3.5,
    walkSpeedFactor: 0.6,
    pathBlockFailCount: 0,
    blockingTimer: 0,
  } as unknown as Creature & { setAnimationState: jest.Mock };
}

function moveTo(owner: Creature) {
  const action = new ActionMoveToPoint();
  action.setOwner(owner);
  action.setParameter(0, ActionParameterType.FLOAT, 16.46);
  action.setParameter(1, ActionParameterType.FLOAT, 19.53);
  action.setParameter(2, ActionParameterType.FLOAT, 0);
  action.setParameter(3, ActionParameterType.DWORD, 1);
  action.setParameter(4, ActionParameterType.DWORD, 0x7f000000);
  action.setParameter(5, ActionParameterType.INT, 1);
  action.setParameter(6, ActionParameterType.FLOAT, 0.1);
  return action;
}

describe("ActionMoveToPoint at a door that is still opening", () => {
  beforeEach(() => {
    mockWalkUpdate.mockReset();
    mockWalkUpdate.mockReturnValue(BLOCKED);
    mockFindWalkClearDetour.mockClear();
    mockPlotPath.mockReset();
    mockPlotPath.mockReturnValue({
      code: WalkPathCode.Ready,
      path: makePath([new Vector3(20.81, 21.15, 0), new Vector3(16.46, 19.53, 0)]),
    });
  });

  it("stands paused until the door opens, without a detour", () => {
    const door = openingDoor();
    const owner = trask(door);
    const action = moveTo(owner);

    for(let i = 0; i < 60; i++) action.update(1 / 60);

    expect(mockFindWalkClearDetour).not.toHaveBeenCalled();
    // One step ran into the door; after that it waits without stepping.
    expect(mockWalkUpdate).toHaveBeenCalledTimes(1);
    expect(owner.speed).toBe(0);
    expect(owner.walkSpeedFactor).toBe(0);
    expect((owner as any).setAnimationState).toHaveBeenLastCalledWith(ModuleCreatureAnimState.PAUSE);
  });

  it("walks on once the door has opened", () => {
    const door = openingDoor();
    const owner = trask(door);
    const action = moveTo(owner);

    for(let i = 0; i < 10; i++) action.update(1 / 60);
    expect(mockWalkUpdate).toHaveBeenCalledTimes(1);

    door.openState = ModuleDoorOpenState.OPEN2;
    mockWalkUpdate.mockReturnValue(1);
    action.update(1 / 60);

    expect(mockWalkUpdate).toHaveBeenCalledTimes(2);
    expect((owner as any).setAnimationState).toHaveBeenLastCalledWith(ModuleCreatureAnimState.RUNNING);
  });

  it("waits too when the step slides along the door instead of reporting blocked", () => {
    const door = openingDoor();
    const owner = trask(door);
    // The drive skids 3 cm sideways along the door each step: not blocked,
    // but no headway toward the waypoint past it.
    mockWalkUpdate.mockImplementation(() => {
      owner.position.y += 0.03;
      return 1;
    });
    const action = moveTo(owner);

    action.update(1 / 60);

    expect(action.waitingForDoor).toBe(door);
    expect(owner.speed).toBe(0);
    expect(owner.walkSpeedFactor).toBe(0);
    for(let i = 0; i < 30; i++) action.update(1 / 60);
    expect(mockWalkUpdate).toHaveBeenCalledTimes(1);
  });

  it("keeps walking when a step makes headway past an opening door", () => {
    const door = openingDoor();
    const owner = trask(door);
    mockWalkUpdate.mockImplementation(() => {
      owner.position.x -= 0.05;
      return 1;
    });
    const action = moveTo(owner);

    for(let i = 0; i < 5; i++) action.update(1 / 60);

    expect(action.waitingForDoor).toBeUndefined();
    expect(mockWalkUpdate).toHaveBeenCalledTimes(5);
  });

  it("still detours from a stall that no door explains", () => {
    const door = openingDoor();
    door.alsoOpenState = ModuleDoorOpenState.CLOSED;
    const owner = trask(door);
    const action = moveTo(owner);

    for(let i = 0; i < 60; i++) action.update(1 / 60);

    expect(mockFindWalkClearDetour).toHaveBeenCalled();
  });
});
