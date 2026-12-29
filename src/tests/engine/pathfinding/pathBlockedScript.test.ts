/**
 * What a walker's scripts hear when a step meets somebody.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { ActionMoveToPoint } from "@engine/actions/ActionMoveToPoint";
import { Area } from "@engine/module/area/Area";
import { AreaPath } from "@engine/module/area/AreaPath";
import { ensureMovementState } from "@engine/movement/creatureMovementState";
import { SurfaceMaterial } from "@engine/movement/SurfaceMaterial";
import { OdysseyModelUtility } from "@engine/odyssey/OdysseyModelUtility";
import { goRoundCreature } from "@engine/pathfinding/pathBlocked";
import { ComputedPath } from "@engine/pathfinding/ComputedPath";
import { resetPathPlanBudget } from "@engine/pathfinding/pathPlanBudget";
import { GameState } from "@engine/runtime/GameState";
import { makeCreature } from "./pathingHarness";
import { makeGridWalkmesh } from "../../helpers/gridWalkmesh";

const SIZE = 12;
const FLOOR = 0, WALL = 1;
const FRIENDLY = 50, HOSTILE = 0;
const SCRIPT = 'k_def_pathfail01';

const material = (walk: boolean) => SurfaceMaterial.From2DA({ walk: walk ? '1' : '0', walkcheck: '1', lineofsight: '0', grass: '0' });

/** Only the rows from `from` to `to` can be walked. */
function makeFloor(from = 0, to = SIZE): any {
  const wok = makeGridWalkmesh(SIZE);
  for(let y = 0; y < SIZE; y++){
    if(y >= from && y < to) continue;
    for(let x = 0; x < SIZE; x++) wok.walkTypes[(y * SIZE + x) * 2] = wok.walkTypes[(y * SIZE + x) * 2 + 1] = WALL;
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
  area.path = new AreaPath(area);
  return area;
}

function addPerson(area: any, id: number, x: number, y: number, standing = FRIENDLY): any {
  const person: any = makeCreature(area, id, x, y, {
    getAppearance: () => ({ perspace: 0.35, creperspace: 0.4, hitradius: 0.25 }),
    standing,
    getReputation: (other: any) => Math.min(standing, other?.standing ?? standing),
    clearLocomotionState: () => {},
    helperColor: { r: 1, g: 1, b: 1 },
  });
  person.setComputedPath = (path: unknown) => { person.path = path; };
  person.getComputedPath = () => person.path;
  return person;
}

function orderWalk(walker: any, x: number, y: number): any {
  const move: any = new ActionMoveToPoint();
  move.owner = walker;
  [x, y, 0].forEach((v, i) => move.setParameter(i, ActionParameterType.FLOAT, v));
  move.setParameter(3, ActionParameterType.DWORD, walker.area.id);
  move.setParameter(4, ActionParameterType.DWORD, 0x7f000000);
  move.setParameter(5, ActionParameterType.INT, 1);
  move.setParameter(6, ActionParameterType.FLOAT, 0);
  move.setParameter(8, ActionParameterType.FLOAT, 0);
  walker.actionQueue.push(move);
  return move;
}

/** Sets off for x 10; `other` steps into the way once the walk has begun. */
function walkInto(area: any, walker: any, other: any): ActionStatus {
  const move = orderWalk(walker, 10, walker.position.y);
  const spot = other.position.clone();
  other.position.set(100, 100, 0);
  let status = ActionStatus.IN_PROGRESS;
  for(let tick = 0; tick < 300 && status === ActionStatus.IN_PROGRESS; tick++){
    if(tick === 3) other.position.copy(spot);
    resetPathPlanBudget();
    area.frameLosCache.clear();
    area.frameWalkCandidateCache.clear();
    status = move.update(1 / 30);
  }
  return status;
}

describe("a walker's way is blocked", () => {
  let heard: { blocker: number | undefined; enemy: number | undefined }[];
  let react: (walker: any) => void;

  beforeEach(() => {
    jest.spyOn(performance, "now").mockReturnValue(0);
    OdysseyModelUtility.SURFACEMATERIALS = [];
    OdysseyModelUtility.SURFACEMATERIALS[FLOOR] = material(true);
    OdysseyModelUtility.SURFACEMATERIALS[WALL] = material(false);
    heard = [];
    react = () => {};
    Object.assign(GameState as any, {
      GameKey: GameEngineType.KOTOR,
      PartyManager: { party: [], getCurrentPlayer: (): undefined => undefined },
      GameObjectManager: { GetObjectById: (): undefined => undefined, GetClientObjectById: (): undefined => undefined },
      ActionFactory: { ActionMoveToPoint },
      NWScript: {
        Run: (name: string, walker: any) => {
          expect(name).toBe(SCRIPT);
          heard.push({ blocker: ensureMovementState(walker).blockingObject?.id, enemy: walker.foundEnemyCreature?.id });
          react(walker);
        },
      },
    });
  });

  afterEach(() => { jest.restoreAllMocks(); });

  it("hears of an enemy once, and still goes round it", () => {
    const area = makeFloor();
    const walker = addPerson(area, 1, 2, 6);
    expect(walkInto(area, walker, addPerson(area, 2, 6, 6, HOSTILE))).toBe(ActionStatus.COMPLETE);
    expect(heard).toEqual([{ blocker: 2, enemy: 2 }]);
    expect(walker.position.x).toBeGreaterThan(9.8);
  });

  it("hears nothing of somebody else it can go round", () => {
    const area = makeFloor();
    const walker = addPerson(area, 1, 2, 6);
    const busy = addPerson(area, 2, 6, 6);
    busy.actionQueue.push({ type: 'busy' });
    expect(walkInto(area, walker, busy)).toBe(ActionStatus.COMPLETE);
    expect(walker.reportedInTheWay?.id).toBe(2);
    expect(heard).toEqual([]);
    expect(walker.position.x).toBeGreaterThan(9.8);
  });

  it("drops the walk when the script turns to the enemy", () => {
    const area = makeFloor();
    const walker = addPerson(area, 1, 2, 6);
    const attack: any = { type: 'attack' };
    react = () => {
      walker.actionQueue.length = 0;
      walker.actionQueue.push(attack);
    };
    expect(walkInto(area, walker, addPerson(area, 2, 6, 6, HOSTILE))).toBe(ActionStatus.COMPLETE);
    expect(walker.position.x).toBeLessThan(6);
    expect([...walker.actionQueue]).toEqual([attack]);
  });

  function meet(area: any, others: any[]): any {
    const walker = addPerson(area, 1, 4.5, 6);
    walker.path = ComputedPath.FromVector3List([new Vector3(10, 6, 0)]);
    goRoundCreature(walker, others[0]);
    return walker;
  }

  it("ends the walk at the first one it cannot get round", () => {
    const area = makeFloor(5, 7);
    const walker = addPerson(area, 1, 2, 6);
    expect(walkInto(area, walker, addPerson(area, 2, 6, 6))).toBe(ActionStatus.COMPLETE);
    expect(walker.walkBumpCount).toBe(1);
    expect(walker.position.x).toBeGreaterThan(4.5);
    expect(walker.position.x).toBeLessThan(6);
  });

  it("keeps going after somebody alive, whoever shuts the way", () => {
    const area = makeFloor(5, 7);
    const walker = addPerson(area, 1, 2, 6);
    walker.hasLineOfSight = () => false;
    const prey = Object.assign(addPerson(area, 3, 10, 6), { isDead: () => false });
    (GameState as any).GameObjectManager.GetClientObjectById = () => prey;
    expect(walkInto(area, walker, addPerson(area, 2, 6, 6))).toBe(ActionStatus.IN_PROGRESS);
    expect(walker.walkBumpCount).toBeGreaterThan(1);
  });

  it("gives up on somebody met again in the same place, but goes round one who moved", () => {
    const area = makeFloor();
    const other = addPerson(area, 2, 6, 6);
    const walker = addPerson(area, 1, 4.5, 6);
    const meetAgain = () => {
      walker.path = ComputedPath.FromVector3List([new Vector3(10, 6, 0)]);
      return goRoundCreature(walker, other, true);
    };
    expect(meetAgain()).toMatchObject({ spliced: true, shut: false });
    expect(meetAgain()).toMatchObject({ spliced: false, shut: true });
    other.position.x = 6.2;
    expect(meetAgain()).toMatchObject({ spliced: true, shut: false });
  });

  it("hears that there is no way round, with no enemy named", () => {
    const area = makeFloor(5, 7);
    meet(area, [addPerson(area, 2, 6, 6)]);
    expect(heard).toEqual([{ blocker: 2, enemy: undefined }]);
  });

  it("hears of an enemy standing on the way round", () => {
    const area = makeFloor(5, 12);
    meet(area, [addPerson(area, 2, 6, 6), addPerson(area, 3, 6, 7.2, HOSTILE)]);
    expect(heard).toEqual([{ blocker: 2, enemy: 3 }]);
  });

  it("hears nothing when the walk ends right beside the one in the way", () => {
    const area = makeFloor();
    const walker = addPerson(area, 1, 4.5, 6);
    walker.path = ComputedPath.FromVector3List([new Vector3(5.8, 6, 0)]);
    goRoundCreature(walker, addPerson(area, 2, 6, 6));
    expect(heard).toEqual([]);
  });

  it("hears again once the enemy has moved, but not after six bumps", () => {
    const area = makeFloor();
    const enemy = addPerson(area, 2, 6, 6, HOSTILE);
    const walker = meet(area, [enemy]);
    goRoundCreature(walker, enemy);
    expect(heard).toHaveLength(1);
    enemy.position.x = 6.2;
    goRoundCreature(walker, enemy);
    expect(heard).toHaveLength(2);
    enemy.position.x = 6.4;
    walker.walkBumpCount = 6;
    goRoundCreature(walker, enemy);
    expect(heard).toHaveLength(2);
  });
});
