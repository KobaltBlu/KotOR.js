/**
 * Walks through a crowd, planned and walked for real on a small floor: 12 by
 * 12 metres with a wall across the middle, open at one end.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";
import { GameState } from "@engine/runtime/GameState";
import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { ActionMoveToPoint } from "@engine/actions/ActionMoveToPoint";
import { Area } from "@engine/module/area/Area";
import { AreaPath } from "@engine/module/area/AreaPath";
import { Creature } from "@engine/module/creature/Creature";
import { SurfaceMaterial } from "@engine/movement/SurfaceMaterial";
import { OdysseyModelUtility } from "@engine/odyssey/OdysseyModelUtility";
import { PathPoint } from "@engine/pathfinding/PathPoint";
import { resetPathPlanBudget } from "@engine/pathfinding/pathPlanBudget";
import EngineLocation from "@engine/runtime/EngineLocation";
import { makeCreature } from "../pathfinding/pathingHarness";
import { makeGridWalkmesh } from "../../helpers/gridWalkmesh";

const SIZE = 12;
const DT = 1 / 30;
const FLOOR = 0, WALL = 1;
/** Room two people of this size need between them. */
const APART = 0.8;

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

type Walk = { status: ActionStatus; end: Vector3; walked: number; closest: number };

/** @param lateBudget The first tick has no time left for planning. */
function walkTo(area: any, walker: any, x: number, y: number, lateBudget = false, eachTick: (tick: number) => void = () => {}): Walk {
  const move: any = new ActionMoveToPoint();
  move.owner = walker;
  // The leader, whom nobody steps aside for.
  (GameState as any).PartyManager = { party: [walker], getCurrentPlayer: () => walker };
  [x, y, 0].forEach((v, i) => move.setParameter(i, ActionParameterType.FLOAT, v));
  move.setParameter(3, ActionParameterType.DWORD, area.id);
  move.setParameter(4, ActionParameterType.DWORD, 0x7f000000);
  move.setParameter(5, ActionParameterType.INT, 1);
  move.setParameter(6, ActionParameterType.FLOAT, 0);
  move.setParameter(8, ActionParameterType.FLOAT, 0);

  let status = ActionStatus.IN_PROGRESS, walked = 0, closest = Infinity;
  for(let tick = 0; tick < 600 && status === ActionStatus.IN_PROGRESS; tick++){
    resetPathPlanBudget();
    if(!tick && lateBudget) clock += 1000;
    area.frameLosCache.clear();
    area.frameWalkCandidateCache.clear();
    eachTick(tick);
    const before = walker.position.clone();
    status = move.update(DT);
    walked += before.distanceTo(walker.position);
    for(const other of area.creatures){
      if(other !== walker) closest = Math.min(closest, other.position.distanceTo(walker.position));
    }
  }
  return { status, end: walker.position.clone(), walked, closest };
}

/** Planning is timed; a clock that stands still keeps the speed of the machine out of it. */
let clock = 0;
const ROUND_THE_WALL: [number, number][] = [[2, 3], [10.5, 3], [10.5, 9], [2, 9]];

describe("walking through a crowd", () => {
  beforeEach(() => {
    jest.spyOn(performance, "now").mockImplementation(() => clock);
    OdysseyModelUtility.SURFACEMATERIALS = [];
    OdysseyModelUtility.SURFACEMATERIALS[FLOOR] = material(true);
    OdysseyModelUtility.SURFACEMATERIALS[WALL] = material(false);
    const state = GameState as any;
    state.GameKey = GameEngineType.KOTOR;
    state.PartyManager = { party: [] };
    state.GameObjectManager = { GetObjectById: (): undefined => undefined, GetClientObjectById: (): undefined => undefined };
    state.ActionFactory = { ActionMoveToPoint };
  });

  afterEach(() => { jest.restoreAllMocks(); });

  it("follows the route past people without brushing into them", () => {
    const area = makeFloor(9, ROUND_THE_WALL);
    [[10.6, 9.4], [8.2, 4], [10, 6.1], [9.5, 3.2]].forEach(([x, y], i) => addPerson(area, 10 + i, x, y));
    const walk = walkTo(area, addPerson(area, 1, 2.3, 2.9), 2, 9);
    expect(walk.status).toBe(ActionStatus.COMPLETE);
    expect(walk.end.distanceTo(new Vector3(2, 9, 0))).toBeLessThan(0.11);
    expect(walk.closest).toBeGreaterThanOrEqual(APART);
  });

  it("finds a way round from a spot too close to somebody", () => {
    const area = makeFloor(9, ROUND_THE_WALL);
    addPerson(area, 10, 4.7, 3);
    const walk = walkTo(area, addPerson(area, 1, 4, 3), 2, 9);
    expect(walk.status).toBe(ActionStatus.COMPLETE);
    expect(walk.end.distanceTo(new Vector3(2, 9, 0))).toBeLessThan(0.11);
  });

  it("ends beside a goal somebody stands on, also when the plan takes a second tick", () => {
    const area = makeFloor(9, ROUND_THE_WALL);
    addPerson(area, 10, 2.6, 9.2);
    const walk = walkTo(area, addPerson(area, 1, 2.3, 2.9), 2.6, 9.3, true);
    expect(walk.status).toBe(ActionStatus.COMPLETE);
    const short = walk.end.distanceTo(new Vector3(2.6, 9.3, 0));
    expect(short).toBeGreaterThan(0.5);
    expect(short).toBeLessThan(2.9);
  });

  it("finds the way from right on a path point", () => {
    const area = makeFloor(9, ROUND_THE_WALL);
    const walk = walkTo(area, addPerson(area, 1, 2, 3), 2, 9);
    expect(walk.status).toBe(ActionStatus.COMPLETE);
  });

  it("gives the order up after walking into people six times", () => {
    const area = makeFloor(0, []);
    const pest = addPerson(area, 10, 11, 1);
    const walker = addPerson(area, 1, 6, 1);
    // Somebody keeps stepping in front of the walker.
    const walk = walkTo(area, walker, 6, 11, false, (tick) => {
      if(tick % 6 === 5) pest.position.set(walker.position.x, walker.position.y + 0.95, 0);
    });
    expect(walk.status).toBe(ActionStatus.COMPLETE);
    expect(walker.walkBumpCount).toBe(6);
    expect(walk.end.distanceTo(new Vector3(6, 11, 0))).toBeGreaterThan(1);
  });

  it("gives the order up sooner when the same people stand in the same place", () => {
    const area = makeFloor(9, ROUND_THE_WALL);
    [[9.9, 5.5], [11.1, 6.6], [11.1, 3.9], [10.5, 5.4]].forEach(([x, y], i) => addPerson(area, 10 + i, x, y));
    const walker = addPerson(area, 1, 2.3, 2.9);
    expect(walkTo(area, walker, 2, 9).status).toBe(ActionStatus.COMPLETE);
    expect(walker.walkBumpCount).toBeLessThan(6);
  });

  it("stays put when a wall cuts the goal off", () => {
    const area = makeFloor(SIZE, []);
    const walk = walkTo(area, addPerson(area, 1, 2, 9), 2, 3);
    expect(walk.status).toBe(ActionStatus.FAILED);
    expect(walk.walked).toBeLessThan(0.01);
  });

  describe("in a fight, beside companions who are already in it", () => {
    const FIGHT: [number, number][] = [[6.2, 2.7], [4.8, 1.27]];
    const ENEMY = new Vector3(7.65, 3.01, 0);

    /** Walks up to the enemy; the longest distance covered in one tick is the biggest hop. */
    function closeIn(fights: boolean){
      const area = makeFloor(0, [[1, 1], [11, 1], [11, 5], [1, 5]]);
      FIGHT.forEach(([x, y], i) => addPerson(area, 10 + i, x, y));
      const enemy = addPerson(area, 20, ENEMY.x, ENEMY.y);
      const walker = addPerson(area, 1, 6.06, 1.9);
      walker.combatData = { lastAttemptedAttackTarget: fights ? enemy : undefined };
      const last = walker.position.clone();
      let hop = 0;
      const track = () => { hop = Math.max(hop, last.distanceTo(walker.position)); last.copy(walker.position); };
      const walk = walkTo(area, walker, 6.65, 2.01, false, track);
      track();
      return { ...walk, hop };
    }

    it("steps in from where it stands", () => {
      const walk = closeIn(true);
      expect(walk.status).toBe(ActionStatus.COMPLETE);
      expect(walk.hop).toBeLessThan(0.3);
      expect(walk.end.distanceTo(ENEMY)).toBeLessThan(1.6);
    });

    it("gets clear first when it isn't fighting", () => {
      expect(closeIn(false).hop).toBeGreaterThan(0.9);
    });
  });

  it("goes as far as it can when only people are in the way", () => {
    const area = makeFloor(0, []);
    for(let i = 0; i <= 12; i++) addPerson(area, 10 + i, i, 6);
    const walk = walkTo(area, addPerson(area, 1, 5.5, 2), 5.5, 10);
    expect(walk.end.y).toBeGreaterThan(3.5);
    expect(walk.end.y).toBeLessThan(5.6);
  });
});

describe("moveToLocation", () => {
  it("asks for the spot itself, with somebody beside it or not", () => {
    const area = makeFloor(0, []);
    addPerson(area, 10, 5.5, 5);
    const walker = addPerson(area, 1, 2, 3);
    (GameState as any).ActionFactory = { ActionMoveToPoint };
    const spot = new EngineLocation(5, 5, 0, 1, 0, 0, area);
    Creature.prototype.moveToLocation.call(walker, spot, true);
    const move: any = walker.actionQueue[0];
    expect(move.getParameter(6)).toBe(0);
    expect(move.getParameter(8)).toBe(0);
  });
});
