/**
 * Live-chase in-place repath preserves walkSpeedFactor.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";
import { GameEngineType } from "@core/enums/engine/GameEngineType";

const mockPlotPath = jest.fn();
const mockWalkUpdate = jest.fn();

jest.mock("@engine/render/odyssey", () => ({
  OdysseyModel3D: class {},
  OdysseyObject3D: class {},
  OdysseyLight3D: class {},
}));

jest.mock("@engine/runtime/GameState", () => ({
  GameState: {
    module: { area: { id: 1 } },
    raycaster: { ray: { origin: { copy: () => {} }, direction: { copy: () => {} } }, far: 0 },
    ActionFactory: {},
    GameObjectManager: {
      GetObjectById: (id: number) => {
        if(id === 2){
          return {
            id: 2,
            position: { x: 1.174, y: 0, z: 0 },
            isDead: () => false,
          };
        }
        if(id === 3){
          return {
            id: 3,
            __waypoint: true,
            position: { x: 1.174, y: 0, z: 0 },
          };
        }
        return undefined;
      },
    },
    PartyManager: { party: [] as any[] },
  },
}));

jest.mock("@engine/actions/reachTransition", () => ({ reachTransition: () => {} }));

jest.mock("@engine/pathfinding/walkPath", () => ({
  WalkPathCode: { Ready: 0, Incomplete: 1, Fail: 3 },
  buildWalkPath: (...args: unknown[]) => mockPlotPath(...args),
}));

jest.mock("@engine/pathfinding/creatureWalk", () => ({
  CreatureWalkResult: { OK: 1, ARRIVED: 2, BLOCKED: 3 },
  tickCreatureWalk: (...args: unknown[]) => mockWalkUpdate(...args),
}));

const mockIsWalkmeshHopBlocked = jest.fn(() => false);
const mockDropWalkmeshBlockedPathPrefix = jest.fn((..._args: any[]) => 0);
const mockFindWalkClearDetour = jest.fn(() => undefined);
const mockPathHopsAreWalkClear = jest.fn(() => true);
const mockIsWalkmeshEdgeWalkClear = jest.fn(() => true);
const mockIsWalkmeshLegClear = jest.fn((..._args: any[]) => true);

jest.mock("@engine/pathfinding/pathHopsClear", () => ({
  WALKMESH_BLOCK_REPATH_FRAMES: 3,
  isWalkmeshHopBlocked: (...args: unknown[]) => mockIsWalkmeshHopBlocked(...(args as Parameters<typeof mockIsWalkmeshHopBlocked>)),
  dropWalkmeshBlockedPathPrefix: (...args: unknown[]) =>
    mockDropWalkmeshBlockedPathPrefix(...(args as Parameters<typeof mockDropWalkmeshBlockedPathPrefix>)),
  findWalkClearDetour: (...args: unknown[]) => mockFindWalkClearDetour(...(args as Parameters<typeof mockFindWalkClearDetour>)),
  pathHopsAreWalkClear: (...args: unknown[]) => mockPathHopsAreWalkClear(...(args as Parameters<typeof mockPathHopsAreWalkClear>)),
  isWalkmeshEdgeWalkClear: (...args: unknown[]) => mockIsWalkmeshEdgeWalkClear(...(args as Parameters<typeof mockIsWalkmeshEdgeWalkClear>)),
  isWalkmeshLegClear: (...args: unknown[]) => mockIsWalkmeshLegClear(...(args as Parameters<typeof mockIsWalkmeshLegClear>)),
}));

jest.mock("@engine/pathfinding/interAreaPath", () => ({
  beginInterAreaPath: () => {},
}));

jest.mock("@core/utility/BitWise", () => ({
  BitWise: {
    // Objects are every type here except waypoints (a waypoint target is a
    // place, not a use-range target), unless they say so.
    InstanceOfObject: (value: unknown, mask: number) =>
      typeof value === "object" && value !== null &&
      (mask !== (1 << 18) /* GameObjectType.Waypoint */ || !!(value as { __waypoint?: boolean }).__waypoint),
    InstanceOf: () => true,
  },
}));

const mockTeleport = jest.fn();
jest.mock("@engine/movement/teleport", () => ({
  teleportObject: (...args: unknown[]) => mockTeleport(...args),
}));

jest.mock("@engine/combat/attackRange", () => ({
  getPathPersonalSpace: () => 0.5,
  getCreaturePersonalSpace: () => 0.5,
}));

const mockFindSafeLocation = jest.fn<(...args: any[]) => any>();

jest.mock("@engine/pathfinding/openWalkLocation", () => ({
  findOpenWalkLocation: (...args: unknown[]) => mockFindSafeLocation(...args),
}));

const mockEnsureSafeStanding = jest.fn((..._args: any[]) => false);

jest.mock("@engine/pathfinding/safeStanding", () => ({
  ensureSafeStandingPosition: (...args: unknown[]) => mockEnsureSafeStanding(...(args as Parameters<typeof mockEnsureSafeStanding>)),
}));

jest.mock("@engine/pathfinding/safeWalkPoint", () => ({
  isSafeWalkPoint: () => true,
}));

const mockIsInUseRange = jest.fn(() => false);

jest.mock("@engine/actions/useRange", () => ({
  isInUseRange: (...args: unknown[]) => mockIsInUseRange(...(args as Parameters<typeof mockIsInUseRange>)),
  getUseRange: () => ({ ok: true, range: 1.1, point: { x: 0, y: 0, z: 0 } }),
}));

import { ActionMoveToPoint } from "@engine/actions/ActionMoveToPoint";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { WalkPathCode } from "@engine/pathfinding/walkPath";
import type { Creature } from "@engine/module/creature/Creature";
import { GameState } from "@engine/runtime/GameState";

function makeMockPath(points: Vector3[]) {
  const path: any = {
    points: points.map((v) => ({ vector: v.clone() })),
    fixWalkEdges: jest.fn(),
    setColor: jest.fn(),
    realtime: false,
    timer: 20,
    pop() {
      return this.points.shift();
    },
    clone() {
      return makeMockPath(this.points.map((p: { vector: Vector3 }) => p.vector));
    },
    merge(other: { points: Array<{ vector: Vector3 }> }) {
      const end = this.points[this.points.length - 1];
      const start = other.points[0];
      let rest = other.points;
      if(
        end &&
        start &&
        end.vector.distanceToSquared(start.vector) < 1e-8
      ){
        rest = other.points.slice(1);
      }
      this.points = [...this.points, ...rest.map((p) => ({ vector: p.vector.clone() }))];
      return this;
    },
  };
  return path;
}

describe("ActionMoveToPoint live-chase repath", () => {
  beforeEach(() => {
    mockPlotPath.mockReset();
    mockWalkUpdate.mockReset();
    mockIsInUseRange.mockReset();
    mockIsInUseRange.mockReturnValue(false);
    mockIsWalkmeshHopBlocked.mockReset();
    mockIsWalkmeshHopBlocked.mockReturnValue(false);
    mockDropWalkmeshBlockedPathPrefix.mockReset();
    mockDropWalkmeshBlockedPathPrefix.mockReturnValue(0);
    mockFindWalkClearDetour.mockReset();
    mockFindWalkClearDetour.mockReturnValue(undefined);
    mockPathHopsAreWalkClear.mockReset();
    mockPathHopsAreWalkClear.mockReturnValue(true);
    mockIsWalkmeshEdgeWalkClear.mockReset();
    mockIsWalkmeshEdgeWalkClear.mockReturnValue(true);
    mockEnsureSafeStanding.mockReset();
    mockEnsureSafeStanding.mockReturnValue(false);
    mockFindSafeLocation.mockReset();
    mockFindSafeLocation.mockImplementation((_area: unknown, center: Vector3, out: Vector3) => {
      out.copy(center);
      return true;
    });
    mockWalkUpdate.mockReturnValue(1);
    mockPlotPath.mockReturnValue({
      code: WalkPathCode.Ready,
      path: {
        points: [{ vector: new Vector3(5, 0, 0) }],
        fixWalkEdges: () => {},
        setColor: () => {},
        realtime: true,
        timer: 20,
        pop: () => {},
      },
    });
  });

  it("repathToLiveTargetInPlace does not zero walkSpeedFactor", () => {
    const owner = {
      id: 1,
      position: new Vector3(0, 0, 0),
      area: {
        id: 1,
        getNearestWalkablePoint: (p: Vector3) => p.clone(),
        isPointWalkable: () => true,
      },
      walkSpeedFactor: 0.85,
      setComputedPath: () => {},
      getComputedPath: (): undefined => undefined,
      clearLocomotionState: jest.fn(),
    } as unknown as Creature;

    const target = {
      id: 2,
      position: new Vector3(8, 0, 0),
      area: { id: 1 },
      isDead: () => false,
    };

    const action = new ActionMoveToPoint();
    action.setOwner(owner);
    action.setParameter(0, ActionParameterType.FLOAT, 3);
    action.setParameter(1, ActionParameterType.FLOAT, 0);
    action.setParameter(2, ActionParameterType.FLOAT, 0);
    action.setParameter(3, ActionParameterType.DWORD, 1);
    action.setParameter(4, ActionParameterType.DWORD, target.id);
    action.setParameter(5, ActionParameterType.INT, 1);
    action.setParameter(6, ActionParameterType.FLOAT, 2.0);
    (action as { target: unknown }).target = target;
    action.real_target_position.copy(target.position);
    action.target_position.set(3, 0, 0);

    action.repathToLiveTargetInPlace();

    expect(owner.walkSpeedFactor).toBe(0.85);
    expect(owner.clearLocomotionState).not.toHaveBeenCalled();
    expect(action.target_position.x).toBeCloseTo(8, 4);
    expect(mockFindSafeLocation).toHaveBeenCalled();
    // Only spots within reach of the target count: the move's range (2.0)
    // beats the use range (1.1) here.
    expect(mockFindSafeLocation.mock.calls[0][3]).toMatchObject({
      radius: 2,
      requireLineOfSight: true,
    });
    const accept = (mockFindSafeLocation.mock.calls[0][3] as { accept: (p: Vector3) => boolean }).accept;
    expect(accept(new Vector3(6.5, 0, 0))).toBe(true);
    expect(accept(new Vector3(5.5, 0, 0))).toBe(false);
    expect(mockPlotPath).toHaveBeenCalled();
  });

  it("repathToLiveTargetInPlace falls back to live target when open/safe walk location fails", () => {
    mockFindSafeLocation.mockImplementation((_area: unknown, center: Vector3, out: Vector3) => {
      out.set(-1, -1, -1);
      return false;
    });
    const owner = {
      id: 1,
      position: new Vector3(0, 0, 0),
      area: {
        id: 1,
        getNearestWalkablePoint: (p: Vector3) => p.clone().set(99, 99, 0),
        isPointWalkable: () => true,
      },
      walkSpeedFactor: 0.85,
      setComputedPath: () => {},
      getComputedPath: (): undefined => undefined,
      clearLocomotionState: jest.fn(),
    } as unknown as Creature;

    const target = {
      id: 2,
      position: new Vector3(8, 0, 0),
      area: { id: 1 },
      isDead: () => false,
    };

    const action = new ActionMoveToPoint();
    action.setOwner(owner);
    action.setParameter(0, ActionParameterType.FLOAT, 3);
    action.setParameter(1, ActionParameterType.FLOAT, 0);
    action.setParameter(2, ActionParameterType.FLOAT, 0);
    action.setParameter(3, ActionParameterType.DWORD, 1);
    action.setParameter(4, ActionParameterType.DWORD, target.id);
    action.setParameter(5, ActionParameterType.INT, 1);
    action.setParameter(6, ActionParameterType.FLOAT, 2.0);
    (action as { target: unknown }).target = target;
    action.real_target_position.copy(target.position);
    action.target_position.set(3, 0, 0);

    action.repathToLiveTargetInPlace();

    expect(action.target_position.x).toBeCloseTo(8, 4);
    expect(action.target_position.y).toBeCloseTo(0, 4);
  });

  it("measures chase drift from where the target was planned, not from the open spot beside it", () => {
    // A big target leaves no room on its own spot: the open spot is 2.5 m short
    // of it, further than the 2 m drift threshold.
    mockFindSafeLocation.mockImplementation((_area: unknown, center: Vector3, out: Vector3) => {
      out.copy(center).setX(center.x - 2.5);
      return true;
    });
    const owner = {
      id: 1,
      position: new Vector3(2.2, 0, 0),
      area: {
        id: 1,
        getNearestWalkablePoint: (p: Vector3) => p.clone(),
        isPointWalkable: () => true,
      },
      walkSpeedFactor: 1,
      setComputedPath: () => {},
      getComputedPath: (): undefined => undefined,
      clearLocomotionState: jest.fn(),
    } as unknown as Creature;
    const target = {
      id: 2,
      position: new Vector3(8, 0, 0),
      area: { id: 1 },
      isDead: () => false,
    };

    const action = new ActionMoveToPoint();
    action.setOwner(owner);
    action.setParameter(3, ActionParameterType.DWORD, 1);
    action.setParameter(4, ActionParameterType.DWORD, target.id);
    (action as { target: unknown }).target = target;
    action.real_target_position.copy(target.position);

    action.repathToLiveTargetInPlace();
    expect(action.target_position.x).toBeCloseTo(5.5, 4);
    // The target has not moved: no repath, however far the open spot is.
    expect(action.shouldRepathToMovingTarget(5.8)).toBe(false);

    // Once the target itself moves past the threshold (0.4 of the distance
    // to it, here 4.32 m), chase it again.
    action.real_target_position.set(13, 0, 0);
    expect(action.shouldRepathToMovingTarget(10.8)).toBe(true);
  });

  it("calculatePath plots in the owner area, not the module singleton area", () => {
    const ownerArea = {
      id: 99,
      getNearestWalkablePoint: (p: Vector3) => p.clone(),
      isPointWalkable: () => true,
    };
    const owner = {
      id: 1,
      position: new Vector3(0, 0, 0),
      rotation: { z: 0 },
      area: ownerArea,
      walkSpeedFactor: 0.85,
      locomotionScale: 1,
      movementSpeed: 1,
      helperColor: 0,
      setComputedPath: jest.fn(),
      getComputedPath: (): undefined => undefined,
      clearLocomotionState: jest.fn(),
      setFacing: jest.fn(),
      setAnimationState: jest.fn(),
      getWalkSpeed: () => 1.7,
      getRunSpeed: () => 5.4,
      walk: false,
      force: 0,
      speed: 0,
    } as unknown as Creature;

    const action = new ActionMoveToPoint();
    action.setOwner(owner);
    action.setParameter(0, ActionParameterType.FLOAT, 5);
    action.setParameter(1, ActionParameterType.FLOAT, 0);
    action.setParameter(2, ActionParameterType.FLOAT, 0);
    action.setParameter(3, ActionParameterType.DWORD, ownerArea.id);
    action.setParameter(4, ActionParameterType.DWORD, 0x7f000000);
    action.setParameter(5, ActionParameterType.INT, 1);
    action.setParameter(6, ActionParameterType.FLOAT, 0.1);
    action.target_position.set(5, 0, 0);

    action.calculatePath();

    expect(mockPlotPath).toHaveBeenCalled();
    expect(mockPlotPath.mock.calls[0][0]).toBe(ownerArea);
  });

  it("syncs cleared owner path after tickCreatureWalk / walk tick blocks", () => {
    let ownerPath: any;
    const path = {
      points: [{ vector: new Vector3(5, 0, 0) }],
      fixWalkEdges: () => {},
      setColor: () => {},
      realtime: true,
      timer: 20,
      pop: jest.fn(),
    };
    const owner = {
      id: 1,
      position: new Vector3(0, 0, 0),
      rotation: { z: 0 },
      area: {
        id: 1,
        getNearestWalkablePoint: (p: Vector3) => p.clone(),
        isPointWalkable: () => true,
      },
      walkSpeedFactor: 0.85,
      locomotionScale: 1,
      movementSpeed: 1,
      helperColor: 0,
      setComputedPath: jest.fn((p: unknown) => { ownerPath = p; }),
      getComputedPath: jest.fn(() => ownerPath),
      clearLocomotionState: jest.fn(),
      setFacing: jest.fn(),
      setAnimationState: jest.fn(),
      getWalkSpeed: () => 1.7,
      getRunSpeed: () => 5.4,
      walk: false,
      force: 0,
      speed: 0,
      collisionTimer: 0,
      blockingTimer: 0,
    } as unknown as Creature;
    mockPlotPath.mockReturnValue({ code: WalkPathCode.Ready, path });
    mockWalkUpdate.mockImplementation(() => {
      owner.setComputedPath(undefined);
      return 3;
    });
    // After sync clears the path, escapeWalkmeshJam replots immediately.
    mockIsWalkmeshHopBlocked.mockReturnValue(false);

    const action = new ActionMoveToPoint();
    action.setOwner(owner);
    action.setParameter(0, ActionParameterType.FLOAT, 5);
    action.setParameter(1, ActionParameterType.FLOAT, 0);
    action.setParameter(2, ActionParameterType.FLOAT, 0);
    action.setParameter(3, ActionParameterType.DWORD, 1);
    action.setParameter(4, ActionParameterType.DWORD, 0x7f000000);
    action.setParameter(5, ActionParameterType.INT, 1);
    action.setParameter(6, ActionParameterType.FLOAT, 0.1);
    action.target_position.set(5, 0, 0);

    action.calculatePath();
    mockPlotPath.mockClear();
    // Full update path: BLOCKED clears owner path — escape replots without throwing
    // on computedPath.timer (creatureLoco crash).
    const status = action.update(1 / 60);

    expect(mockWalkUpdate).toHaveBeenCalled();
    expect(mockPlotPath).toHaveBeenCalled();
    expect(status).toBe(ActionStatus.IN_PROGRESS);
  });

  it("completes live chase when isInUseRange even if dist > param range", () => {
    // end_m01aa k_pend_traskdl40: tickCreatureWalk / walk tick early-outs at use.range+0.1 while
    // MoveToPoint used only param-6 — hung PauseConversation forever.
    const owner = {
      id: 1,
      position: new Vector3(0, 0, 0),
      rotation: { z: 0 },
      area: {
        id: 1,
        getNearestWalkablePoint: (p: Vector3) => p.clone(),
        isPointWalkable: () => true,
      },
      walkSpeedFactor: 1,
      locomotionScale: 1,
      movementSpeed: 1,
      helperColor: 0,
      setComputedPath: jest.fn(),
      getComputedPath: jest.fn(),
      clearLocomotionState: jest.fn(),
      setFacing: jest.fn(),
      setAnimationState: jest.fn(),
      getWalkSpeed: () => 1.7,
      getRunSpeed: () => 5.4,
      openSpot: undefined,
      force: 0,
      speed: 0,
      animState: 0,
      collisionTimer: 0,
      blockingTimer: 0,
    } as unknown as Creature;

    mockIsInUseRange.mockReturnValue(true);

    const action = new ActionMoveToPoint();
    action.setOwner(owner);
    action.setParameter(0, ActionParameterType.FLOAT, 1.174);
    action.setParameter(1, ActionParameterType.FLOAT, 0);
    action.setParameter(2, ActionParameterType.FLOAT, 0);
    action.setParameter(3, ActionParameterType.DWORD, 1);
    action.setParameter(4, ActionParameterType.DWORD, 2);
    action.setParameter(5, ActionParameterType.INT, 1);
    action.setParameter(6, ActionParameterType.FLOAT, 1.1);

    expect(action.update(1 / 60)).toBe(ActionStatus.COMPLETE);
    expect(mockIsInUseRange).toHaveBeenCalled();
  });

  it("completes door/placeable use-range move when isInUseRange even if dist > param range", () => {
    // Same tickCreatureWalk / walk tick UseRange early-out as live chase — without this, OpenDoor /
    // UseObject never run after walking into range (must re-click).
    const owner = {
      id: 1,
      position: new Vector3(0, 0, 0),
      rotation: { z: 0 },
      area: {
        id: 1,
        getNearestWalkablePoint: (p: Vector3) => p.clone(),
        isPointWalkable: () => true,
      },
      walkSpeedFactor: 1,
      locomotionScale: 1,
      movementSpeed: 1,
      helperColor: 0,
      setComputedPath: jest.fn(),
      getComputedPath: jest.fn(),
      clearLocomotionState: jest.fn(),
      setFacing: jest.fn(),
      setAnimationState: jest.fn(),
      getWalkSpeed: () => 1.7,
      getRunSpeed: () => 5.4,
      openSpot: undefined,
      force: 0,
      speed: 0,
      animState: 0,
      collisionTimer: 0,
      blockingTimer: 0,
    } as unknown as Creature;

    mockIsInUseRange.mockReturnValue(true);

    const action = new ActionMoveToPoint();
    action.setOwner(owner);
    action.setParameter(0, ActionParameterType.FLOAT, 1.174);
    action.setParameter(1, ActionParameterType.FLOAT, 0);
    action.setParameter(2, ActionParameterType.FLOAT, 0);
    action.setParameter(3, ActionParameterType.DWORD, 1);
    // OBJECT_INVALID would skip use-range completion; any real target id counts
    action.setParameter(4, ActionParameterType.DWORD, 2);
    action.setParameter(5, ActionParameterType.INT, 1);
    action.setParameter(6, ActionParameterType.FLOAT, 1.1);

    expect(action.update(1 / 60)).toBe(ActionStatus.COMPLETE);
    expect(owner.clearLocomotionState).toHaveBeenCalled();
  });

  it("does not end a move to a waypoint at use range (its own range decides)", () => {
    // A walker asked for 0.45 m of a waypoint must not stop at use range and
    // have its script ask again forever.
    const owner = {
      id: 1,
      position: new Vector3(0, 0, 0),
      rotation: { z: 0 },
      area: {
        id: 1,
        getNearestWalkablePoint: (p: Vector3) => p.clone(),
        isPointWalkable: () => true,
      },
      walkSpeedFactor: 1,
      locomotionScale: 1,
      movementSpeed: 1,
      helperColor: 0,
      setComputedPath: jest.fn(),
      getComputedPath: jest.fn(),
      clearLocomotionState: jest.fn(),
      setFacing: jest.fn(),
      setAnimationState: jest.fn(),
      getWalkSpeed: () => 1.7,
      getRunSpeed: () => 5.4,
      openSpot: undefined,
      force: 0,
      speed: 0,
      animState: 0,
      collisionTimer: 0,
      blockingTimer: 0,
    } as unknown as Creature;

    mockIsInUseRange.mockReturnValue(true);

    const action = new ActionMoveToPoint();
    action.setOwner(owner);
    action.setParameter(0, ActionParameterType.FLOAT, 1.174);
    action.setParameter(1, ActionParameterType.FLOAT, 0);
    action.setParameter(2, ActionParameterType.FLOAT, 0);
    action.setParameter(3, ActionParameterType.DWORD, 1);
    action.setParameter(4, ActionParameterType.DWORD, 3);
    action.setParameter(5, ActionParameterType.INT, 1);
    action.setParameter(6, ActionParameterType.FLOAT, 0.45);

    expect(action.update(1 / 60)).not.toBe(ActionStatus.COMPLETE);
    expect(owner.clearLocomotionState).not.toHaveBeenCalled();
  });

  it("on walkmesh BLOCKED with stale hop, replots from current position", () => {
    const pathPoints = [
      { vector: new Vector3(79.16, 74.6, 0) },
      { vector: new Vector3(80.32, 73.0, 0) },
    ];
    const path = {
      points: pathPoints,
      fixWalkEdges: () => {},
      setColor: () => {},
      realtime: false,
      timer: -0.16,
      pop: jest.fn(() => {
        pathPoints.shift();
      }),
    };
    let ownerPath: unknown = path;
    const owner = {
      id: 1,
      position: new Vector3(79.62, 72.31, 0),
      rotation: { z: 0 },
      area: {
        id: 1,
        getNearestWalkablePoint: (p: Vector3) => p.clone(),
        isPointWalkable: () => true,
      },
      walkSpeedFactor: 1,
      locomotionScale: 1,
      movementSpeed: 1,
      helperColor: 0,
      setComputedPath: jest.fn((p: unknown) => { ownerPath = p; }),
      getComputedPath: jest.fn(() => ownerPath),
      clearLocomotionState: jest.fn(),
      setFacing: jest.fn(),
      setAnimationState: jest.fn(),
      getWalkSpeed: () => 1.7,
      getRunSpeed: () => 5.4,
      walk: false,
      force: 0,
      speed: 0,
      collisionTimer: 0,
      blockingTimer: 6,
      pathFindApproachPersonalSpace: 0,
    } as unknown as Creature;

    mockWalkUpdate.mockReturnValue(3); // BLOCKED
    mockIsWalkmeshHopBlocked
      .mockReturnValueOnce(true) // first hop blocked
      .mockReturnValueOnce(true) // still blocked after drop
      .mockReturnValueOnce(false) // calculatePath narrow-corridor drive check
      .mockReturnValueOnce(false); // clear after replot
    mockDropWalkmeshBlockedPathPrefix.mockImplementation(() => {
      // leave a still-blocked final point
      while(pathPoints.length > 1) pathPoints.shift();
      return 1;
    });
    mockPlotPath.mockReturnValue({
      code: WalkPathCode.Ready,
      path: {
        points: [{ vector: new Vector3(80.32, 73.0, 0) }],
        fixWalkEdges: () => {},
        setColor: () => {},
        realtime: false,
        timer: 20,
        pop: () => {},
      },
    });

    const action = new ActionMoveToPoint();
    action.setOwner(owner);
    action.setParameter(0, ActionParameterType.FLOAT, 80.32);
    action.setParameter(1, ActionParameterType.FLOAT, 73.0);
    action.setParameter(2, ActionParameterType.FLOAT, 0);
    action.setParameter(3, ActionParameterType.DWORD, 1);
    action.setParameter(4, ActionParameterType.DWORD, 0x7f000000);
    action.setParameter(5, ActionParameterType.INT, 1);
    action.setParameter(6, ActionParameterType.FLOAT, 0.1);
    action.target_position.set(80.32, 73.0, 0);
    action.calculatePath();
    // Seed the stale path the creature was following.
    (action as { computedPath?: unknown }).computedPath = path;
    ownerPath = path;
    mockPlotPath.mockClear();
    // After seeding stale path, reset hop-blocked sequence for the update frame.
    mockIsWalkmeshHopBlocked.mockReset();
    mockIsWalkmeshHopBlocked
      .mockReturnValueOnce(true) // first hop blocked
      .mockReturnValueOnce(true) // still blocked after drop
      .mockReturnValueOnce(false) // calculatePath during replot
      .mockReturnValueOnce(false); // after replot clear

    const status = action.update(1 / 60);
    expect(status).toBe(ActionStatus.IN_PROGRESS);
    expect(mockIsWalkmeshHopBlocked).toHaveBeenCalled();
    expect(mockDropWalkmeshBlockedPathPrefix).toHaveBeenCalled();
    // repathFromCurrentPosition → calculatePath → buildWalkPath
    expect(mockPlotPath).toHaveBeenCalled();
  });

  it("throttles jam repath+detour to at most once per 500ms", () => {
    const makePath = () => {
      const pathPoints = [{ vector: new Vector3(79.16, 74.6, 0) }];
      return {
        points: pathPoints,
        fixWalkEdges: () => {},
        setColor: () => {},
        realtime: false,
        timer: 10,
        pop: jest.fn(() => { pathPoints.shift(); }),
      };
    };
    let ownerPath: unknown = makePath();
    const owner = {
      id: 1,
      position: new Vector3(79.62, 72.31, 0),
      rotation: { z: 0 },
      area: {
        id: 1,
        getNearestWalkablePoint: (p: Vector3) => p.clone(),
        isPointWalkable: () => true,
      },
      walkSpeedFactor: 1,
      locomotionScale: 1,
      movementSpeed: 1,
      helperColor: 0,
      setComputedPath: jest.fn((p: unknown) => { ownerPath = p; }),
      getComputedPath: jest.fn(() => ownerPath),
      clearLocomotionState: jest.fn(),
      setFacing: jest.fn(),
      setAnimationState: jest.fn(),
      getWalkSpeed: () => 1.7,
      getRunSpeed: () => 5.4,
      walk: false,
      force: 0,
      speed: 0,
      collisionTimer: 0,
      blockingTimer: 6,
      pathFindApproachPersonalSpace: 0,
    } as unknown as Creature;

    mockWalkUpdate.mockReturnValue(3); // BLOCKED
    mockIsWalkmeshHopBlocked
      .mockReturnValueOnce(true)  // first hop blocked
      .mockReturnValueOnce(true)  // still blocked after drop → escape
      .mockReturnValueOnce(false); // clear after jam replot
    mockDropWalkmeshBlockedPathPrefix.mockImplementation((
      _area: unknown,
      _pos: unknown,
      path: { points: unknown[] }
    ) => {
      path.points.length = 0;
      return 1;
    });
    mockFindWalkClearDetour.mockReturnValue(undefined);
    mockPlotPath.mockReturnValue({
      code: WalkPathCode.Ready,
      path: {
        points: [{ vector: new Vector3(80.32, 73.0, 0) }],
        fixWalkEdges: () => {},
        setColor: () => {},
        realtime: false,
        timer: 20,
        pop: () => {},
      },
    });

    const action = new ActionMoveToPoint();
    action.setOwner(owner);
    action.setParameter(0, ActionParameterType.FLOAT, 80.32);
    action.setParameter(1, ActionParameterType.FLOAT, 73.0);
    action.setParameter(2, ActionParameterType.FLOAT, 0);
    action.setParameter(3, ActionParameterType.DWORD, 1);
    action.setParameter(4, ActionParameterType.DWORD, 0x7f000000);
    action.setParameter(5, ActionParameterType.INT, 1);
    action.setParameter(6, ActionParameterType.FLOAT, 0.1);
    action.target_position.set(80.32, 73.0, 0);
    (action as { computedPath?: unknown }).computedPath = ownerPath;
    mockPlotPath.mockClear();

    expect(action.update(1 / 60)).toBe(ActionStatus.IN_PROGRESS);
    expect(mockPlotPath).toHaveBeenCalledTimes(1);

    // Re-seed a blocked path; cooldown still active (~0.48s left).
    ownerPath = makePath();
    (action as { computedPath?: unknown }).computedPath = ownerPath;
    mockPlotPath.mockClear();
    mockFindWalkClearDetour.mockClear();
    mockIsWalkmeshHopBlocked.mockReset();
    mockIsWalkmeshHopBlocked.mockReturnValue(true);

    expect(action.update(1 / 60)).toBe(ActionStatus.IN_PROGRESS);
    expect(mockPlotPath).not.toHaveBeenCalled();
    expect(mockFindWalkClearDetour).not.toHaveBeenCalled();

    // After cooldown elapses, jam escape may replot again.
    (action as { jamRepathCooldown: number }).jamRepathCooldown = 0;
    ownerPath = makePath();
    (action as { computedPath?: unknown }).computedPath = ownerPath;
    mockPlotPath.mockClear();
    mockIsWalkmeshHopBlocked.mockReset();
    mockIsWalkmeshHopBlocked
      .mockReturnValueOnce(true)
      .mockReturnValueOnce(true)
      .mockReturnValueOnce(false);

    expect(action.update(1 / 60)).toBe(ActionStatus.IN_PROGRESS);
    expect(mockPlotPath).toHaveBeenCalledTimes(1);
  });

  it("on walkmesh BLOCKED when replot stays blocked, uses walk-clear detour", () => {
    const path = {
      points: [{ vector: new Vector3(79.16, 75.05, 0) }],
      fixWalkEdges: () => {},
      setColor: () => {},
      realtime: false,
      timer: 10,
      pop: () => {},
    };
    let ownerPath: unknown = path;
    const owner = {
      id: 1,
      position: new Vector3(78.95, 76.02, 0),
      rotation: { z: 0 },
      area: {
        id: 1,
        getNearestWalkablePoint: (p: Vector3) => p.clone(),
        isPointWalkable: () => true,
      },
      walkSpeedFactor: 1,
      locomotionScale: 1,
      movementSpeed: 1,
      helperColor: 0,
      setComputedPath: jest.fn((p: unknown) => { ownerPath = p; }),
      getComputedPath: jest.fn(() => ownerPath),
      clearLocomotionState: jest.fn(),
      setFacing: jest.fn(),
      setAnimationState: jest.fn(),
      getWalkSpeed: () => 1.7,
      getRunSpeed: () => 5.4,
      walk: false,
      force: 0,
      speed: 0,
      collisionTimer: 0,
      blockingTimer: 6,
      pathFindApproachPersonalSpace: 0,
    } as unknown as Creature;

    const detour = new Vector3(79.5, 76.02, 0);
    const realDest = new Vector3(80.32, 73.0, 0);
    mockWalkUpdate.mockReturnValue(3);
    mockIsWalkmeshHopBlocked
      .mockReturnValueOnce(true) // enter recovery
      .mockReturnValueOnce(true) // still after drop
      .mockReturnValueOnce(false) // calculatePath drive check during replot
      .mockReturnValueOnce(true) // after direct replot still blocked
      .mockReturnValueOnce(false); // first hop of merged path clear
    mockFindWalkClearDetour.mockReturnValue(detour);
    mockPlotPath.mockImplementation((_area: unknown, _owner: unknown, info: any) => {
      return {
        code: WalkPathCode.Ready,
        path: makeMockPath([info.origin.clone(), info.dest.clone()]),
      };
    });

    const action = new ActionMoveToPoint();
    action.setOwner(owner);
    action.setParameter(0, ActionParameterType.FLOAT, realDest.x);
    action.setParameter(1, ActionParameterType.FLOAT, realDest.y);
    action.setParameter(2, ActionParameterType.FLOAT, realDest.z);
    action.setParameter(3, ActionParameterType.DWORD, 1);
    action.setParameter(4, ActionParameterType.DWORD, 0x7f000000);
    action.setParameter(5, ActionParameterType.INT, 1);
    action.setParameter(6, ActionParameterType.FLOAT, 0.1);
    action.target_position.copy(realDest);
    action.real_target_position.copy(realDest);
    (action as { computedPath?: unknown }).computedPath = path;
    ownerPath = path;

    expect(action.update(1 / 60)).toBe(ActionStatus.IN_PROGRESS);
    expect(mockFindWalkClearDetour).toHaveBeenCalled();
    // Destination params stay on the real attack target — not the detour.
    expect(action.target_position.x).toBeCloseTo(realDest.x, 3);
    expect(action.target_position.y).toBeCloseTo(realDest.y, 3);
    expect(action.getParameter<number>(0)).toBeCloseTo(realDest.x, 3);
    expect(action.getParameter<number>(1)).toBeCloseTo(realDest.y, 3);
    // Merged path installed: first hop toward detour, not immediate complete.
    const installed = (action as { computedPath?: { points: Array<{ vector: Vector3 }> } }).computedPath;
    expect(installed?.points?.length).toBeGreaterThan(1);
    expect(installed!.points[0].vector.x).toBeCloseTo(detour.x, 2);
    expect(mockWalkUpdate).toHaveBeenCalled();
  });

  it("off-walkmesh BLOCKED escape installs synthetic hop without mutating dest", () => {
    const path = {
      points: [{ vector: new Vector3(79.16, 75.05, 0) }],
      fixWalkEdges: () => {},
      setColor: () => {},
      realtime: false,
      timer: 10,
      pop: () => {},
    };
    let ownerPath: unknown = path;
    const owner = {
      id: 1,
      position: new Vector3(78.95, 76.02, 0),
      rotation: { z: 0 },
      area: {
        id: 1,
        getNearestWalkablePoint: (p: Vector3) =>
          new Vector3(79.4, 76.02, p.z),
        isPointWalkable: (p: Vector3) => p.x > 79.2,
      },
      walkSpeedFactor: 1,
      locomotionScale: 1,
      movementSpeed: 1,
      helperColor: 0,
      setComputedPath: jest.fn((p: unknown) => { ownerPath = p; }),
      getComputedPath: jest.fn(() => ownerPath),
      clearLocomotionState: jest.fn(),
      setFacing: jest.fn(),
      setAnimationState: jest.fn(),
      getWalkSpeed: () => 1.7,
      getRunSpeed: () => 5.4,
      walk: false,
      force: 0,
      speed: 0,
      collisionTimer: 0,
      blockingTimer: 6,
      pathFindApproachPersonalSpace: 0,
    } as unknown as Creature;

    const detour = new Vector3(79.4, 76.02, 0);
    const realDest = new Vector3(80.32, 73.0, 0);
    mockWalkUpdate.mockReturnValue(3);
    mockIsWalkmeshHopBlocked
      .mockReturnValueOnce(true) // enter recovery
      .mockReturnValueOnce(true) // still after drop
      .mockReturnValueOnce(false) // calculatePath drive check during replot
      .mockReturnValueOnce(true); // after replot still blocked → detour
    mockFindWalkClearDetour.mockReturnValue(detour);
    // Only leg2 (detour → dest) is built through buildWalkPath; leg1 is synthetic.
    mockPlotPath.mockImplementation((_area: unknown, _owner: unknown, info: any) => {
      return {
        code: WalkPathCode.Ready,
        path: makeMockPath([info.origin.clone(), info.dest.clone()]),
      };
    });

    const action = new ActionMoveToPoint();
    action.setOwner(owner);
    action.setParameter(0, ActionParameterType.FLOAT, realDest.x);
    action.setParameter(1, ActionParameterType.FLOAT, realDest.y);
    action.setParameter(2, ActionParameterType.FLOAT, realDest.z);
    action.setParameter(3, ActionParameterType.DWORD, 1);
    action.setParameter(4, ActionParameterType.DWORD, 0x7f000000);
    action.setParameter(5, ActionParameterType.INT, 1);
    action.setParameter(6, ActionParameterType.FLOAT, 0.1);
    action.target_position.copy(realDest);
    action.real_target_position.copy(realDest);
    (action as { computedPath?: unknown }).computedPath = path;
    ownerPath = path;

    expect(action.update(1 / 60)).toBe(ActionStatus.IN_PROGRESS);
    expect(action.target_position.x).toBeCloseTo(realDest.x, 3);
    expect(action.getParameter<number>(0)).toBeCloseTo(realDest.x, 3);
    const installed = (action as { computedPath?: { points: Array<{ vector: Vector3 }> } }).computedPath;
    expect(installed?.points?.length).toBeGreaterThan(0);
    expect(installed!.points[0].vector.x).toBeCloseTo(detour.x, 2);
  });

  it("detour leg2 Fail with walk-clear straight chord uses direct dest hop", () => {
    let ownerPath: unknown;
    const owner = {
      id: 1,
      position: new Vector3(76.74, 83.28, 0),
      rotation: { z: 0 },
      area: {
        id: 1,
        getNearestWalkablePoint: (p: Vector3) => p.clone(),
        isPointWalkable: () => true,
      },
      walkSpeedFactor: 1,
      locomotionScale: 1,
      movementSpeed: 1,
      helperColor: 0,
      setComputedPath: jest.fn((p: unknown) => { ownerPath = p; }),
      getComputedPath: jest.fn(() => ownerPath),
      clearLocomotionState: jest.fn(),
      setFacing: jest.fn(),
      setAnimationState: jest.fn(),
      getWalkSpeed: () => 1.7,
      getRunSpeed: () => 5.4,
      walk: false,
      force: 0,
      speed: 0,
      collisionTimer: 0,
      blockingTimer: 0,
      pathFindApproachPersonalSpace: 0,
      pathFindDrivePersonalSpace: -1,
    } as unknown as Creature;

    const detour = new Vector3(77.89, 80.51, 0);
    const realDest = new Vector3(80.32, 73.0, 0);
    mockFindWalkClearDetour.mockReturnValue(detour);
    mockIsWalkmeshEdgeWalkClear.mockReturnValue(true);
    mockPathHopsAreWalkClear.mockReturnValue(true);
    mockIsWalkmeshHopBlocked.mockReturnValue(false);
    mockWalkUpdate.mockReturnValue(1);

    let plotCalls = 0;
    mockPlotPath.mockImplementation((_area: unknown, _owner: unknown, info: any) => {
      plotCalls++;
      // Initial calculatePath + leg1 Ready; leg2 graph Fail (poison PTH).
      if(plotCalls === 1){
        return { code: WalkPathCode.Fail };
      }
      if(plotCalls === 2){
        return {
          code: WalkPathCode.Ready,
          path: makeMockPath([info.origin.clone(), info.dest.clone()]),
        };
      }
      return { code: WalkPathCode.Fail, path: makeMockPath([info.origin.clone(), info.dest.clone()]) };
    });

    const action = new ActionMoveToPoint();
    action.setOwner(owner);
    action.setParameter(0, ActionParameterType.FLOAT, realDest.x);
    action.setParameter(1, ActionParameterType.FLOAT, realDest.y);
    action.setParameter(2, ActionParameterType.FLOAT, realDest.z);
    action.setParameter(3, ActionParameterType.DWORD, 1);
    action.setParameter(4, ActionParameterType.DWORD, 30);
    action.setParameter(5, ActionParameterType.INT, 1);
    action.setParameter(6, ActionParameterType.FLOAT, 2.1);

    expect(action.update(1 / 60)).toBe(ActionStatus.IN_PROGRESS);
    expect(mockFindWalkClearDetour).toHaveBeenCalled();
    expect(mockIsWalkmeshEdgeWalkClear).toHaveBeenCalled();
    expect(action.target_position.x).toBeCloseTo(realDest.x, 3);
    expect(action.getParameter<number>(0)).toBeCloseTo(realDest.x, 3);
    const installed = (action as { computedPath?: { points: Array<{ vector: Vector3 }> } }).computedPath;
    expect(installed?.points?.length).toBeGreaterThan(1);
    const last = installed!.points[installed!.points.length - 1].vector;
    expect(last.x).toBeCloseTo(realDest.x, 2);
    expect(last.y).toBeCloseTo(realDest.y, 2);
    expect(owner.pathFindDrivePersonalSpace).toBe(0);
  });

  it("on walkmesh BLOCKED when replot and detour fail, returns FAILED", () => {
    const path = {
      points: [{ vector: new Vector3(79.16, 75.05, 0) }],
      fixWalkEdges: () => {},
      setColor: () => {},
      realtime: false,
      timer: 10,
      pop: () => {},
    };
    let ownerPath: unknown = path;
    const owner = {
      id: 1,
      position: new Vector3(78.95, 76.02, 0),
      rotation: { z: 0 },
      area: {
        id: 1,
        getNearestWalkablePoint: (p: Vector3) => p.clone(),
        isPointWalkable: () => true,
      },
      walkSpeedFactor: 1,
      locomotionScale: 1,
      movementSpeed: 1,
      helperColor: 0,
      setComputedPath: jest.fn((p: unknown) => { ownerPath = p; }),
      getComputedPath: jest.fn(() => ownerPath),
      clearLocomotionState: jest.fn(),
      setFacing: jest.fn(),
      setAnimationState: jest.fn(),
      getWalkSpeed: () => 1.7,
      getRunSpeed: () => 5.4,
      walk: false,
      force: 0,
      speed: 0,
      collisionTimer: 0,
      blockingTimer: 6,
      pathFindApproachPersonalSpace: 0,
    } as unknown as Creature;

    mockWalkUpdate.mockReturnValue(3);
    mockIsWalkmeshHopBlocked.mockReturnValue(true);
    mockFindWalkClearDetour.mockReturnValue(undefined);
    mockPlotPath.mockReturnValue({ code: WalkPathCode.Fail });

    const action = new ActionMoveToPoint();
    action.setOwner(owner);
    action.setParameter(0, ActionParameterType.FLOAT, 80.32);
    action.setParameter(1, ActionParameterType.FLOAT, 73.0);
    action.setParameter(2, ActionParameterType.FLOAT, 0);
    action.setParameter(3, ActionParameterType.DWORD, 1);
    action.setParameter(4, ActionParameterType.DWORD, 0x7f000000);
    action.setParameter(5, ActionParameterType.INT, 1);
    action.setParameter(6, ActionParameterType.FLOAT, 0.1);
    action.target_position.set(80.32, 73.0, 0);
    (action as { computedPath?: unknown }).computedPath = path;
    ownerPath = path;

    expect(action.update(1 / 60)).toBe(ActionStatus.FAILED);
    expect(mockFindWalkClearDetour).toHaveBeenCalled();
    expect(owner.clearLocomotionState).toHaveBeenCalled();
  });

  it("on walkmesh BLOCKED when within arrive range but multi-point path still walking, completes", () => {
    // Multi-point paths keep walking while dist > 0.5 even if dist <= param-6 range.
    // Walkmesh BLOCKED must still complete once within arrive range.
    const path = {
      points: [
        { vector: new Vector3(0.8, 0, 0) },
        { vector: new Vector3(1.0, 0, 0) },
      ],
      fixWalkEdges: () => {},
      setColor: () => {},
      realtime: false,
      timer: 10,
      pop: () => {},
    };
    let ownerPath: unknown = path;
    const owner = {
      id: 1,
      position: new Vector3(0, 0, 0),
      rotation: { z: 0 },
      area: {
        id: 1,
        getNearestWalkablePoint: (p: Vector3) => p.clone(),
        isPointWalkable: () => true,
      },
      walkSpeedFactor: 1,
      locomotionScale: 1,
      movementSpeed: 1,
      helperColor: 0,
      setComputedPath: jest.fn((p: unknown) => { ownerPath = p; }),
      getComputedPath: jest.fn(() => ownerPath),
      clearLocomotionState: jest.fn(),
      setFacing: jest.fn(),
      setAnimationState: jest.fn(),
      getWalkSpeed: () => 1.7,
      getRunSpeed: () => 5.4,
      walk: false,
      force: 0,
      speed: 0,
      collisionTimer: 0,
      blockingTimer: 6,
    } as unknown as Creature;

    mockWalkUpdate.mockReturnValue(3); // BLOCKED
    mockIsWalkmeshHopBlocked.mockReturnValue(true);

    const action = new ActionMoveToPoint();
    action.setOwner(owner);
    action.setParameter(0, ActionParameterType.FLOAT, 1.0);
    action.setParameter(1, ActionParameterType.FLOAT, 0);
    action.setParameter(2, ActionParameterType.FLOAT, 0);
    action.setParameter(3, ActionParameterType.DWORD, 1);
    action.setParameter(4, ActionParameterType.DWORD, 0x7f000000);
    action.setParameter(5, ActionParameterType.INT, 1);
    action.setParameter(6, ActionParameterType.FLOAT, 2.1);
    action.target_position.set(1.0, 0, 0);
    (action as { computedPath?: unknown }).computedPath = path;

    expect(action.update(1 / 60)).toBe(ActionStatus.COMPLETE);
    expect(mockWalkUpdate).toHaveBeenCalled();
    expect(owner.clearLocomotionState).toHaveBeenCalled();
  });

  it("stopMoving on COMPLETE recovers via ensureSafeStandingPosition", () => {
    const owner = {
      id: 1,
      position: new Vector3(1.0, 0, 0),
      area: {
        id: 1,
        getNearestWalkablePoint: (p: Vector3) => p.clone(),
        isPointWalkable: () => true,
      },
      rotation: { z: 0 },
      actionQueue: { addFront: jest.fn() },
      helperColor: 0,
      setComputedPath: jest.fn(),
      getComputedPath: (): undefined => undefined,
      clearLocomotionState: jest.fn(),
      setFacing: jest.fn(),
      setAnimationState: jest.fn(),
      getWalkSpeed: () => 1.7,
      getRunSpeed: () => 5.4,
      walk: false,
      force: 0,
      speed: 0,
      pathFindDrivePersonalSpace: 0,
    } as unknown as Creature;

    const action = new ActionMoveToPoint();
    action.setOwner(owner);
    action.setParameter(0, ActionParameterType.FLOAT, 1.0);
    action.setParameter(1, ActionParameterType.FLOAT, 0);
    action.setParameter(2, ActionParameterType.FLOAT, 0);
    action.setParameter(3, ActionParameterType.DWORD, 1);
    action.setParameter(4, ActionParameterType.DWORD, 0x7f000000);
    action.setParameter(5, ActionParameterType.INT, 1);
    action.setParameter(6, ActionParameterType.FLOAT, 0.5);
    action.target_position.set(1.0, 0, 0);
    (action as { computedPath?: unknown }).computedPath = makeMockPath([
      new Vector3(1.0, 0, 0),
    ]);

    expect(action.update(1 / 60)).toBe(ActionStatus.COMPLETE);
    expect(mockEnsureSafeStanding).toHaveBeenCalledWith(owner);
    expect(owner.clearLocomotionState).toHaveBeenCalled();
  });

  it("Incomplete mid-smooth path with points is driven (not discarded)", () => {
    const owner = {
      id: 1,
      position: new Vector3(103.15, 99.27, 0),
      rotation: { z: 0 },
      area: {
        id: 1,
        getNearestWalkablePoint: (p: Vector3) => p.clone(),
        isPointWalkable: () => true,
      },
      walkSpeedFactor: 1,
      force: 1,
      speed: 1.5,
      locomotionScale: 1,
      movementSpeed: 1,
      helperColor: 0,
      setComputedPath: jest.fn(),
      getComputedPath: jest.fn(() => undefined),
      clearLocomotionState: jest.fn(),
      setFacing: jest.fn(),
      setAnimationState: jest.fn(),
      getWalkSpeed: () => 1.7,
      getRunSpeed: () => 5.4,
      walk: false,
      collisionTimer: 0,
      blockingTimer: 0,
      pathFindApproachPersonalSpace: 0,
    } as unknown as Creature;

    const midSmoothPath = {
      points: [
        { vector: new Vector3(104, 99, 0) },
        { vector: new Vector3(120, 95, 0) },
      ],
      smoothResume: { cursor: 1 },
      realtime: true,
      timer: 8,
      fixWalkEdges: jest.fn(),
      setColor: jest.fn(),
      pop() {
        return this.points.shift();
      },
    };
    mockPlotPath.mockReturnValue({
      code: WalkPathCode.Incomplete,
      path: midSmoothPath,
    });
    mockWalkUpdate.mockReturnValue(1);

    const action = new ActionMoveToPoint();
    action.setOwner(owner);
    action.setParameter(0, ActionParameterType.FLOAT, 187.95);
    action.setParameter(1, ActionParameterType.FLOAT, 84.2);
    action.setParameter(2, ActionParameterType.FLOAT, 0);
    action.setParameter(3, ActionParameterType.DWORD, 1);
    action.setParameter(5, ActionParameterType.INT, 0);
    action.setParameter(6, ActionParameterType.FLOAT, 1.0);
    action.target_position.set(187.95, 84.2, 0);

    expect(action.update(1 / 60)).toBe(ActionStatus.IN_PROGRESS);
    expect(owner.setComputedPath as jest.Mock<(...args: any[]) => any>).toHaveBeenCalledWith(midSmoothPath);
    expect(mockWalkUpdate).toHaveBeenCalled();
    expect(mockPathHopsAreWalkClear).not.toHaveBeenCalled();
  });

  it("Incomplete empty computedPath replots and pauses walk-in-place", () => {
    const owner = {
      id: 1,
      position: new Vector3(112.1, 91.5, 0),
      rotation: { z: 0 },
      area: {
        id: 1,
        getNearestWalkablePoint: (p: Vector3) => p.clone(),
        isPointWalkable: () => true,
      },
      walkSpeedFactor: 1,
      force: 1,
      speed: 1.5,
      locomotionScale: 1,
      movementSpeed: 1,
      helperColor: 0,
      setComputedPath: jest.fn(),
      getComputedPath: jest.fn(() => undefined),
      clearLocomotionState: jest.fn(),
      setFacing: jest.fn(),
      setAnimationState: jest.fn(),
      getWalkSpeed: () => 1.7,
      getRunSpeed: () => 5.4,
      walk: false,
      collisionTimer: 0,
      blockingTimer: 0,
      pathFindApproachPersonalSpace: 0,
    } as unknown as Creature;

    // First update: still Incomplete / empty → pause + IN_PROGRESS, must call plot.
    mockPlotPath.mockReturnValue({
      code: WalkPathCode.Incomplete,
      path: { points: [], incomplete: true, fixWalkEdges: () => {}, setColor: () => {} },
    });

    const action = new ActionMoveToPoint();
    action.setOwner(owner);
    action.setParameter(0, ActionParameterType.FLOAT, 178.8);
    action.setParameter(1, ActionParameterType.FLOAT, 92.7);
    action.setParameter(2, ActionParameterType.FLOAT, 0);
    action.setParameter(3, ActionParameterType.DWORD, 1);
    action.setParameter(4, ActionParameterType.DWORD, 0x7f000000);
    action.setParameter(5, ActionParameterType.INT, 0);
    action.setParameter(6, ActionParameterType.FLOAT, 0.1);
    action.target_position.set(178.8, 92.7, 0);
    // Simulate post-pop empty Incomplete path (truthy object, zero points).
    (action as { computedPath?: unknown }).computedPath = {
      points: [],
      incomplete: true,
      timer: -1,
      pop: () => {},
    };
    (action as { pathFindInfo?: { lastCode: number; ownerId: number; origin: Vector3; dest: Vector3 } }).pathFindInfo = {
      lastCode: WalkPathCode.Incomplete,
      ownerId: 1,
      origin: owner.position.clone(),
      dest: new Vector3(178.8, 92.7, 0),
    };
    mockPlotPath.mockClear();

    expect(action.update(1 / 60)).toBe(ActionStatus.IN_PROGRESS);
    expect(mockPlotPath).toHaveBeenCalled();
    expect(owner.setAnimationState).toHaveBeenCalledWith(10000); // PAUSE
    expect(owner.force).toBe(0);
    expect(owner.speed).toBe(0);
    expect(owner.walkSpeedFactor).toBe(0);

    // Second update: Ready path resumes walking.
    mockPlotPath.mockReturnValue({
      code: WalkPathCode.Ready,
      path: {
        points: [{ vector: new Vector3(120, 91.5, 0) }],
        fixWalkEdges: () => {},
        setColor: () => {},
        realtime: false,
        timer: 20,
        pop: () => {},
      },
    });
    mockWalkUpdate.mockReturnValue(1);
    mockPlotPath.mockClear();
    (owner.setAnimationState as jest.Mock).mockClear();

    expect(action.update(1 / 60)).toBe(ActionStatus.IN_PROGRESS);
    expect(mockPlotPath).toHaveBeenCalled();
    expect(mockWalkUpdate).toHaveBeenCalled();
  });

  it("replots a body-blocked creature at the retry cadence, not every tick, and keeps the timeout counting", () => {
    let ownerPath: unknown = undefined;
    const owner = {
      id: 1,
      position: new Vector3(0, 0, 0),
      rotation: { z: 0 },
      area: {
        id: 1,
        getNearestWalkablePoint: (p: Vector3) => p.clone(),
        isPointWalkable: () => true,
      },
      walkSpeedFactor: 0,
      locomotionScale: 1,
      movementSpeed: 1,
      helperColor: 0,
      setComputedPath: jest.fn((p: unknown) => { ownerPath = p; }),
      getComputedPath: jest.fn(() => ownerPath),
      clearLocomotionState: jest.fn(),
      setFacing: jest.fn(),
      setAnimationState: jest.fn(),
      getWalkSpeed: () => 1.7,
      getRunSpeed: () => 5.4,
      walk: false,
      force: 0,
      speed: 0,
      collisionTimer: 0,
      blockingTimer: 40,
      pathBlockFailCount: 2,
      pathFindApproachPersonalSpace: 0,
    } as unknown as Creature;
    // Each walk step is body-blocked: the walk tick drops the path again.
    mockWalkUpdate.mockImplementation(() => { ownerPath = undefined; return 3; });
    mockPlotPath.mockImplementation(() => ({
      code: WalkPathCode.Ready,
      path: {
        points: [{ vector: new Vector3(5, 0, 0) }],
        fixWalkEdges: () => {},
        setColor: () => {},
        realtime: false,
        timer: 20,
        pop: () => {},
      },
    }));

    const action = new ActionMoveToPoint();
    action.setOwner(owner);
    action.setParameter(0, ActionParameterType.FLOAT, 5);
    action.setParameter(1, ActionParameterType.FLOAT, 0);
    action.setParameter(2, ActionParameterType.FLOAT, 0);
    action.setParameter(3, ActionParameterType.DWORD, 1);
    action.setParameter(4, ActionParameterType.DWORD, 0x7f000000);
    action.setParameter(5, ActionParameterType.INT, 0);
    action.setParameter(6, ActionParameterType.FLOAT, 0.1);
    action.setParameter(8, ActionParameterType.FLOAT, 10);

    const tick = 1 / 120;
    const plots = () => mockPlotPath.mock.calls.length;
    expect(action.update(tick)).toBe(ActionStatus.IN_PROGRESS);
    const afterFirst = plots();
    expect(afterFirst).toBeGreaterThan(0);

    // Ticks inside the cadence wait (no replot) while the timeout runs down.
    for(let i = 0; i < 2; i++) expect(action.update(tick)).toBe(ActionStatus.IN_PROGRESS);
    expect(plots()).toBe(afterFirst);
    expect(action.getParameter<number>(8)).toBeCloseTo(10 - 3 * tick, 6);

    // Once the cadence elapses it replots again.
    for(let i = 0; i < 2; i++) action.update(tick);
    expect(plots()).toBeGreaterThan(afterFirst);

    // Not body-blocked: every tick may replot.
    (owner as { pathBlockFailCount: number }).pathBlockFailCount = 0;
    mockPlotPath.mockClear();
    action.update(tick);
    action.update(tick);
    expect(plots()).toBeGreaterThanOrEqual(2);
  });

  it("ends the move when its timeout runs out, with the jump queued ahead", () => {
    const queued: unknown[] = [];
    (GameState.ActionFactory as unknown as Record<string, unknown>).ActionJumpToPoint = class {
      parameters: unknown[] = [];
      setParameter(i: number, _t: number, v: unknown){ this.parameters[i] = v; }
    };
    let ownerPath: unknown = undefined;
    const owner = {
      id: 1,
      position: new Vector3(0, 0, 0),
      rotation: { z: 0 },
      area: { id: 1, getNearestWalkablePoint: (p: Vector3) => p.clone(), isPointWalkable: () => true },
      walkSpeedFactor: 0,
      locomotionScale: 1,
      movementSpeed: 1,
      helperColor: 0,
      setComputedPath: jest.fn((p: unknown) => { ownerPath = p; }),
      getComputedPath: jest.fn(() => ownerPath),
      clearLocomotionState: jest.fn(),
      setFacing: jest.fn(),
      setAnimationState: jest.fn(),
      getWalkSpeed: () => 1.7,
      getRunSpeed: () => 5.4,
      walk: false, force: 0, speed: 0, collisionTimer: 0, blockingTimer: 0,
      pathBlockFailCount: 0,
      pathFindApproachPersonalSpace: 0,
      actionQueue: { addFront: (a: unknown) => { queued.unshift(a); } },
    } as unknown as Creature;
    mockWalkUpdate.mockImplementation(() => 1);
    mockPlotPath.mockImplementation(() => ({
      code: WalkPathCode.Ready,
      path: {
        points: [{ vector: new Vector3(5, 0, 0) }],
        fixWalkEdges: () => {}, setColor: () => {}, realtime: false, timer: 20, pop: () => {},
      },
    }));

    const action = new ActionMoveToPoint();
    action.setOwner(owner);
    action.setParameter(0, ActionParameterType.FLOAT, 5);
    action.setParameter(1, ActionParameterType.FLOAT, 0);
    action.setParameter(2, ActionParameterType.FLOAT, 0);
    action.setParameter(3, ActionParameterType.DWORD, 1);
    action.setParameter(4, ActionParameterType.DWORD, 0x7f000000);
    action.setParameter(5, ActionParameterType.INT, 0);
    action.setParameter(6, ActionParameterType.FLOAT, 0.1);
    action.setParameter(8, ActionParameterType.FLOAT, 0.02);

    expect(action.update(0.01)).toBe(ActionStatus.IN_PROGRESS);
    expect(queued.length).toBe(0);
    // Out of time: the move counts as done and one jump, within a metre of the spot, goes ahead of it.
    expect(action.update(0.015)).toBe(ActionStatus.COMPLETE);
    expect(queued.length).toBe(1);
    expect((queued[0] as { parameters: unknown[] }).parameters.slice(4)).toEqual([1, 1, 0, 0]);
  });

  const unplannable = (timeout: number) => {
    const queued: { parameters: unknown[] }[] = [];
    (GameState.ActionFactory as unknown as Record<string, unknown>).ActionWait = class {
      parameters: unknown[] = [];
      setParameter(i: number, _t: number, v: unknown){ this.parameters[i] = v; }
    };
    let ownerPath: unknown = undefined;
    const owner = {
      id: 1,
      position: new Vector3(0, 0, 0),
      rotation: { z: 0 },
      area: { id: 1, getNearestWalkablePoint: (p: Vector3) => p.clone(), isPointWalkable: () => true },
      walkSpeedFactor: 0,
      locomotionScale: 1,
      movementSpeed: 1,
      helperColor: 0,
      setComputedPath: jest.fn((p: unknown) => { ownerPath = p; }),
      getComputedPath: jest.fn(() => ownerPath),
      clearLocomotionState: jest.fn(),
      setFacing: jest.fn(),
      setAnimationState: jest.fn(),
      getWalkSpeed: () => 1.7,
      getRunSpeed: () => 5.4,
      walk: false, force: 0, speed: 0, collisionTimer: 0, blockingTimer: 0,
      pathBlockFailCount: 0,
      pathFindApproachPersonalSpace: 0,
      actionQueue: { addFront: (a: { parameters: unknown[] }) => { queued.unshift(a); } },
    } as unknown as Creature;
    // No path, and no detour around the first hop either.
    mockPlotPath.mockImplementation(() => ({ code: WalkPathCode.Fail, path: undefined }));
    mockFindWalkClearDetour.mockImplementation(() => undefined);

    const action = new ActionMoveToPoint();
    action.setOwner(owner);
    action.setParameter(0, ActionParameterType.FLOAT, 3);
    action.setParameter(1, ActionParameterType.FLOAT, 0);
    action.setParameter(2, ActionParameterType.FLOAT, 0.4);
    action.setParameter(3, ActionParameterType.DWORD, 1);
    action.setParameter(4, ActionParameterType.DWORD, 0x7f000000);
    action.setParameter(5, ActionParameterType.INT, 0);
    action.setParameter(6, ActionParameterType.FLOAT, 0.45);
    action.setParameter(8, ActionParameterType.FLOAT, timeout);
    return { action, queued };
  };

  it("a timed move with no path waits 2-4 s in TSL and is placed on its goal", () => {
    (GameState as { GameKey: unknown }).GameKey = GameEngineType.TSL;
    const { action, queued } = unplannable(30);
    mockTeleport.mockClear();
    expect(action.update(0.01)).toBe(ActionStatus.COMPLETE);
    expect(queued.length).toBe(1);
    const wait = queued[0].parameters[0] as number;
    expect(wait).toBeGreaterThanOrEqual(2);
    expect(wait).toBeLessThan(4);
    expect(mockTeleport).toHaveBeenCalledTimes(1);
    expect(mockTeleport.mock.calls[0].slice(1, 4)).toEqual([3, 0, 0.4]);
  });

  it("an untimed move with no path waits 2-4 s in TSL and fails", () => {
    (GameState as { GameKey: unknown }).GameKey = GameEngineType.TSL;
    const { action, queued } = unplannable(0);
    mockTeleport.mockClear();
    expect(action.update(0.01)).toBe(ActionStatus.FAILED);
    expect(queued.length).toBe(1);
    expect(mockTeleport).not.toHaveBeenCalled();
  });

  it("KotOR doesn't wait when there is no path", () => {
    (GameState as { GameKey: unknown }).GameKey = GameEngineType.KOTOR;
    const { action, queued } = unplannable(0);
    expect(action.update(0.01)).toBe(ActionStatus.FAILED);
    expect(queued.length).toBe(0);
  });
});

describe("ActionMoveToPoint waypoint arrival", () => {
  function makeAction(pos: Vector3, points: Vector3[]) {
    const owner = { id: 1, position: pos, area: { id: 1 } } as unknown as Creature;
    const action = new ActionMoveToPoint();
    action.setOwner(owner);
    (action as any).computedPath = makeMockPath(points);
    // The last step didn't get nearer the waypoint.
    (action as any).waypointHindered = true;
    return { owner, action: action as any };
  }

  beforeEach(() => {
    mockIsWalkmeshLegClear.mockReset();
    mockIsWalkmeshLegClear.mockReturnValue(true);
  });

  // The foot of a ramp: the corner waypoint at (9.79, -4.72), and the next leg
  // runs west up the ramp.
  const corner = new Vector3(9.79, -4.72, 9);
  const upRamp = new Vector3(-9.81, -5.57, 9);

  it("walks right onto a waypoint while nothing hinders it", () => {
    const { owner, action } = makeAction(new Vector3(9.5, -4.31, 9), [corner, upRamp]);
    action.waypointHindered = false;
    expect(action.isPathPointReached(owner, 0.45, 2)).toBe(false);
    expect(action.isPathPointReached(owner, 0, 2)).toBe(true);
  });

  it("leaves a corner waypoint it can't step onto when the next leg is walkable", () => {
    const { owner, action } = makeAction(new Vector3(9.5, -4.31, 9), [corner, upRamp]);
    expect(action.isPathPointReached(owner, 0.45, 2)).toBe(true);
  });

  it("keeps heading for a corner waypoint while the next leg is blocked from here", () => {
    mockIsWalkmeshLegClear.mockReturnValue(false);
    const { owner, action } = makeAction(new Vector3(9.5, -4.31, 9), [corner, upRamp]);
    expect(action.isPathPointReached(owner, 0.45, 2)).toBe(false);
    expect(mockIsWalkmeshLegClear.mock.calls[0][2]).toBe(action.computedPath.points[1].vector);
  });

  it("counts a waypoint reached when standing on it, whatever the next leg", () => {
    mockIsWalkmeshLegClear.mockReturnValue(false);
    const { owner, action } = makeAction(new Vector3(9.75, -4.7, 9), [corner, upRamp]);
    expect(action.isPathPointReached(owner, 0.05, 2)).toBe(true);
  });

  it("the last point is reached once the destination is within range", () => {
    // The lift in 002EBO: the path ends 0.4 short of its use point.
    const last = new Vector3(0.84, -7.49, 0);
    const { owner, action } = makeAction(new Vector3(0.84, -6.5, 0), [last]);
    action.target_position.set(0.84, -7.89, 0);
    // Within range of the last point, but not of the lift.
    expect(action.isPathPointReached(owner, 0.99, 1.15)).toBe(false);
    owner.position.set(0.84, -6.8, 0);
    expect(action.isPathPointReached(owner, 0.69, 1.15)).toBe(true);
    expect(mockIsWalkmeshLegClear).not.toHaveBeenCalled();
  });

  it("the last point is reached on it even when the destination is beyond range", () => {
    const last = new Vector3(0, 0, 0);
    const { owner, action } = makeAction(new Vector3(0.05, 0, 0), [last]);
    action.target_position.set(5, 0, 0);
    expect(action.isPathPointReached(owner, 0.05, 1)).toBe(true);
  });

  it("heads for the live target once the planned spot is reached but the target is still out of range", () => {
    // A walk-up whose open spot sits short of the target (the spot the walker
    // is already standing on) must not plan that spot again forever: the
    // conversation waiting on this move would never resume.
    mockFindSafeLocation.mockImplementation((_area: unknown, _center: Vector3, out: Vector3) => {
      out.set(0.3, 0, 0);
      return true;
    });
    mockPlotPath.mockImplementation((...args: unknown[]) => {
      const dest = (args as Array<{ dest?: Vector3 }>).find((a) => a && a.dest)?.dest;
      return { code: WalkPathCode.Ready, path: makeMockPath([dest ? dest.clone() : new Vector3(0.3, 0, 0)]) };
    });
    mockWalkUpdate.mockReturnValue(1);
    const owner = {
      id: 1,
      position: new Vector3(0, 0, 0),
      rotation: { z: 0 },
      area: {
        id: 1,
        getNearestWalkablePoint: (p: Vector3) => p.clone(),
        isPointWalkable: () => true,
      },
      walkSpeedFactor: 1,
      locomotionScale: 1,
      movementSpeed: 1,
      helperColor: 0,
      setComputedPath: jest.fn(),
      getComputedPath: jest.fn(),
      clearLocomotionState: jest.fn(),
      setFacing: jest.fn(),
      setAnimationState: jest.fn(),
      getWalkSpeed: () => 1.7,
      getRunSpeed: () => 5.4,
      openSpot: undefined,
      force: 0,
      speed: 0,
      animState: 0,
      collisionTimer: 0,
      blockingTimer: 0,
    } as unknown as Creature;

    const action = new ActionMoveToPoint();
    action.setOwner(owner);
    action.setParameter(0, ActionParameterType.FLOAT, 0.3);
    action.setParameter(1, ActionParameterType.FLOAT, 0);
    action.setParameter(2, ActionParameterType.FLOAT, 0);
    action.setParameter(3, ActionParameterType.DWORD, 1);
    action.setParameter(4, ActionParameterType.DWORD, 2);
    action.setParameter(5, ActionParameterType.INT, 0);
    action.setParameter(6, ActionParameterType.FLOAT, 1.1);

    expect(action.update(1 / 60)).toBe(ActionStatus.IN_PROGRESS);
    // Live target (id 2) stands at x 1.174, out of the 1.1 range.
    expect(action.target_position.x).toBeCloseTo(1.174, 3);
  });
});
