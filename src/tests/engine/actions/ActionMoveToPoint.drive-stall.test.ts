/**
 * ActionMoveToPoint gives up on a drive that makes no progress. A waypoint
 * hugging a wall corner can pass the path line test while every walk step is
 * refused, which used to leave the mover pressed against the wall forever.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

const mockPlotPath = jest.fn();
const mockWalkUpdate = jest.fn();
const mockFindSafeLocation = jest.fn();
const mockIsSafeWalkPoint = jest.fn();
const mockEnsureSafeStanding = jest.fn(() => false);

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
  getPathPersonalSpace: () => 1.0,
}));

jest.mock("@engine/pathfinding/open-walk-location", () => ({
  findOpenWalkLocation: (...args: unknown[]) => mockFindSafeLocation(...args),
}));

jest.mock("@engine/pathfinding/ensure-safe-standing", () => ({
  ensureSafeStandingPosition: (...args: unknown[]) => mockEnsureSafeStanding(...(args as Parameters<typeof mockEnsureSafeStanding>)),
}));

jest.mock("@engine/pathfinding/safe-walk-point", () => ({
  isSafeWalkPoint: (...args: unknown[]) => mockIsSafeWalkPoint(...args),
}));

jest.mock("@engine/actions/use-range", () => ({
  isInUseRange: () => false,
}));

import { ActionMoveToPoint } from "@engine/actions/ActionMoveToPoint";
import { ActionStatus } from "@core/enums/actions/ActionStatus";

function makeAction(detourOk: boolean){
  const action: any = Object.create(ActionMoveToPoint.prototype);
  action.driveStallTime = 0;
  action.driveStallEscapes = 0;
  action.tryWalkClearDetour = jest.fn(() => detourOk);
  action.stopMoving = jest.fn();
  action.setComputedPath = jest.fn();
  const owner: any = { position: { x: 0, y: 0 }, blockingTimer: 9 };
  return { action, owner };
}

function stall(action: any, owner: any, seconds: number){
  let status: ActionStatus | null = null;
  for(let t = 0; t < seconds - 1e-9; t += 0.1){
    status = action.checkDriveStall(owner, owner.position.x, owner.position.y, 0.1);
    if(status !== null) return status;
  }
  return status;
}

describe("ActionMoveToPoint drive stall", () => {
  beforeEach(() => { jest.clearAllMocks(); });

  it("waits half a second before acting", () => {
    const { action, owner } = makeAction(true);
    expect(stall(action, owner, 0.4)).toBeNull();
    expect(action.tryWalkClearDetour).not.toHaveBeenCalled();
  });

  it("takes a detour once stuck for half a second", () => {
    const { action, owner } = makeAction(true);
    expect(stall(action, owner, 0.5)).toBeNull();
    expect(action.tryWalkClearDetour).toHaveBeenCalledTimes(1);
    expect(action.driveStallEscapes).toBe(1);
    expect(owner.blockingTimer).toBe(0);
  });

  it("fails after three detours that do not help", () => {
    const { action, owner } = makeAction(true);
    for(let i = 0; i < 3; i++) expect(stall(action, owner, 0.5)).toBeNull();
    expect(stall(action, owner, 0.5)).toBe(ActionStatus.FAILED);
    expect(action.tryWalkClearDetour).toHaveBeenCalledTimes(3);
    expect(action.stopMoving).toHaveBeenCalledWith(owner);
    expect(action.setComputedPath).toHaveBeenCalledWith(undefined);
  });

  it("fails when no detour can be found", () => {
    const { action, owner } = makeAction(false);
    expect(stall(action, owner, 0.5)).toBe(ActionStatus.FAILED);
  });

  it("restarts the clock when the mover makes progress", () => {
    const { action, owner } = makeAction(true);
    stall(action, owner, 0.4);
    owner.position.x = 0.05;
    expect(action.checkDriveStall(owner, 0, 0, 0.1)).toBeNull();
    expect(action.driveStallTime).toBe(0);
    expect(stall(action, owner, 0.4)).toBeNull();
    expect(action.tryWalkClearDetour).not.toHaveBeenCalled();
  });
});
