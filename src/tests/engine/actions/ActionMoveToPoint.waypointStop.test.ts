/**
 * How near to a waypoint or a door a walk ends, walked for real on a small floor:
 * 12 by 12 metres with a wall across the middle, open at one end.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";
import { GameState } from "@engine/runtime/GameState";
import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { ActionMoveToPoint } from "@engine/actions/ActionMoveToPoint";
import { isInUseRange, queueMoveIntoUseRange } from "@engine/actions/useRange";
import { Area } from "@engine/module/area/Area";
import { AreaPath } from "@engine/module/area/AreaPath";
import { SurfaceMaterial } from "@engine/movement/SurfaceMaterial";
import { OdysseyModelUtility } from "@engine/odyssey/OdysseyModelUtility";
import { PathPoint } from "@engine/pathfinding/PathPoint";
import { resetPathPlanBudget } from "@engine/pathfinding/pathPlanBudget";
import { makeCreature } from "../pathfinding/pathingHarness";
import { makeGridWalkmesh } from "../../helpers/gridWalkmesh";

const SIZE = 12;
const DT = 1 / 30;
const FLOOR = 0, WALL = 1;

const material = (walk: boolean) => SurfaceMaterial.From2DA({ walk: walk ? '1' : '0', walkcheck: '1', lineofsight: '0', grass: '0' });

/** The wall fills the row y 6 to 7 from x 0 to `wallEnd`. */
function makeFloor(wallEnd: number, points: [number, number][]): any {
  const wok = makeGridWalkmesh(SIZE);
  for(let x = 0; x < wallEnd; x++){
    const face = (6 * SIZE + x) * 2;
    wok.walkTypes[face] = wok.walkTypes[face + 1] = WALL;
  }
  wok.rebuild();
  const area: any = Object.create(Area.prototype);
  const room = { roomName: "room", collisionManager: { walkmesh: wok }, box: wok.box.clone(), linked_rooms: [] as unknown[] };
  wok.gameObject = room as any;
  Object.assign(area, {
    id: 1, name: "floor", doors: [], creatures: [], placeables: [], triggers: [], rooms: [room],
    frameLosCache: new Map(), frameWalkCandidateCache: new Map(),
    _walkCandidateFaceScratch: [], _walkCandidateEdgeScratch: [], staticBlockerGridDirty: true,
    walkEdges: [...wok.edges.values()], walkFaces: [...wok.walkableFaces],
  });
  const path: any = new AreaPath(area);
  path.points = points.map(([x, y], id) => new PathPoint({ id, vector: new Vector3(x, y, 0), connections: [], area } as any));
  for(let i = 1; i < path.points.length; i++){
    path.points[i].addConnection(path.points[i - 1]);
    path.points[i - 1].addConnection(path.points[i]);
  }
  area.path = path;
  return area;
}

function addPerson(area: any, id: number, x: number, y: number): any {
  const person: any = makeCreature(area, id, x, y, {
    getAppearance: () => ({ perspace: 0.35, creperspace: 0.4, hitradius: 0.25 }),
    clearLocomotionState: () => {},
    helperColor: { r: 1, g: 1, b: 1 },
  });
  person.setComputedPath = (path: unknown) => { person.path = path; };
  person.getComputedPath = () => person.path;
  return person;
}

const ROUND_THE_WALL: [number, number][] = [[2, 3], [10.5, 3], [10.5, 9], [2, 9]];
const RANGE = 2.5;
const WAYPOINT_ID = 900;

const DOOR_ID = 901;

/** Orders a walk to a door used from x, y until it is in reach; `orders` counts the walks that took. */
function walkToDoor(area: any, walker: any, x: number, y: number){
  const point = new Vector3(x, y, 0);
  const door: any = {
    id: DOOR_ID, objectType: GameObjectType.GameObject | GameObjectType.Door, position: point.clone(), area,
    transitionLine: { closestPointToPoint: (_from: Vector3, _clamp: boolean, out: Vector3) => out.copy(point) },
    isOpen: () => false, isLocked: () => false,
  };
  const find = (id: number) => id === DOOR_ID ? door : undefined;
  (GameState as any).GameObjectManager = { GetObjectById: find, GetClientObjectById: find };
  walker.hasLineOfSight = () => true;
  const queue: any[] = [];
  walker.actionQueue.addFront = (action: any) => { action.owner = walker; queue.unshift(action); };
  let orders = 0;
  for(let tick = 0; tick < 600 && !isInUseRange(walker, door); tick++){
    resetPathPlanBudget();
    area.frameLosCache.clear();
    area.frameWalkCandidateCache.clear();
    if(!queue.length){
      queueMoveIntoUseRange(walker, door);
      orders++;
    }
    if(queue[0].update(DT) !== ActionStatus.IN_PROGRESS) queue.shift();
  }
  return { inReach: isInUseRange(walker, door), orders };
}

/** `onTick` runs before each step. */
function walkToWaypoint(area: any, walker: any, x: number, y: number, onTick: (tick: number) => void = () => {}){
  const waypoint: any = { id: WAYPOINT_ID, objectType: GameObjectType.GameObject | GameObjectType.Waypoint, position: new Vector3(x, y, 0), area };
  const find = (id: number) => id === WAYPOINT_ID ? waypoint : undefined;
  (GameState as any).GameObjectManager = { GetObjectById: find, GetClientObjectById: find };
  const move: any = new ActionMoveToPoint();
  move.owner = walker;
  [x, y, 0].forEach((v, i) => move.setParameter(i, ActionParameterType.FLOAT, v));
  move.setParameter(3, ActionParameterType.DWORD, area.id);
  move.setParameter(4, ActionParameterType.DWORD, WAYPOINT_ID);
  move.setParameter(5, ActionParameterType.INT, 1);
  move.setParameter(6, ActionParameterType.FLOAT, RANGE);
  move.setParameter(8, ActionParameterType.FLOAT, 0);
  let status = ActionStatus.IN_PROGRESS;
  for(let tick = 0; tick < 600 && status === ActionStatus.IN_PROGRESS; tick++){
    onTick(tick);
    resetPathPlanBudget();
    area.frameLosCache.clear();
    area.frameWalkCandidateCache.clear();
    status = move.update(DT);
  }
  return { status, left: walker.position.distanceTo(waypoint.position) };
}

describe("walking to a waypoint", () => {
  beforeEach(() => {
    jest.spyOn(performance, "now").mockReturnValue(0);
    OdysseyModelUtility.SURFACEMATERIALS = [];
    OdysseyModelUtility.SURFACEMATERIALS[FLOOR] = material(true);
    OdysseyModelUtility.SURFACEMATERIALS[WALL] = material(false);
    const state = GameState as any;
    state.GameKey = GameEngineType.KOTOR;
    state.PartyManager = { party: [], getCurrentPlayer: (): undefined => undefined };
    state.ActionFactory = { ActionMoveToPoint };
    state.NWScript = { Run: jest.fn() };
  });

  afterEach(() => { jest.restoreAllMocks(); });

  it("stops at the asked distance on a straight way", () => {
    const area = makeFloor(0, []);
    const walk = walkToWaypoint(area, addPerson(area, 1, 2, 3), 9, 9);
    expect(walk.status).toBe(ActionStatus.COMPLETE);
    expect(walk.left).toBeLessThanOrEqual(RANGE);
    expect(walk.left).toBeGreaterThan(RANGE - 0.1);
  });

  it("goes right up to it after a bend", () => {
    const area = makeFloor(9, ROUND_THE_WALL);
    const walk = walkToWaypoint(area, addPerson(area, 1, 2.3, 2.9), 2, 9);
    expect(walk.status).toBe(ActionStatus.COMPLETE);
    expect(walk.left).toBeLessThan(0.4);
  });

  it("keeps the asked distance when somebody stands on it", () => {
    const area = makeFloor(9, ROUND_THE_WALL);
    addPerson(area, 10, 2, 9);
    const walk = walkToWaypoint(area, addPerson(area, 1, 2.3, 2.9), 2, 9);
    expect(walk.status).toBe(ActionStatus.COMPLETE);
    expect(walk.left).toBeLessThanOrEqual(RANGE);
    expect(walk.left).toBeGreaterThan(0.8);
  });

  it("ends where it is when somebody takes the place on the last metres", () => {
    const area = makeFloor(9, ROUND_THE_WALL);
    const other = addPerson(area, 10, 50, 50);
    other.actionQueue.push({ type: 'busy' });
    const walker = addPerson(area, 1, 2.3, 2.9);
    const walk = walkToWaypoint(area, walker, 2, 9, () => {
      if(walker.position.y > 8 && walker.position.x < 4) other.position.set(2, 9, 0);
    });
    expect(walk.status).toBe(ActionStatus.COMPLETE);
    expect(walk.left).toBeLessThanOrEqual(RANGE);
    expect(walk.left).toBeGreaterThan(0.7);
  });

  it("does not move when already near enough", () => {
    const area = makeFloor(0, []);
    const walker = addPerson(area, 1, 7, 9);
    const walk = walkToWaypoint(area, walker, 9, 9);
    expect(walk.status).toBe(ActionStatus.COMPLETE);
    expect(walk.left).toBeCloseTo(2, 5);
  });

  // Nobody fits on these use points: they are 20 cm from the wall.
  it.each([[3, 3], [6, 1], [9, 3], [2, 5]])("gets a door in reach from %d, %d", (x, y) => {
    const area = makeFloor(SIZE, []);
    expect(walkToDoor(area, addPerson(area, 1, x, y), 6, 5.8)).toEqual({ inReach: true, orders: 1 });
  });

  it("gets a door in reach round a bend", () => {
    const area = makeFloor(9, ROUND_THE_WALL);
    expect(walkToDoor(area, addPerson(area, 1, 2.3, 2.9), 3, 7.2).inReach).toBe(true);
  });
});
