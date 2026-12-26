/**
 * Get First/Next ObjectInArea and ObjectInShape: which objects, in which order.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import '@engine/module';
import { Vector3 } from '@math';
import { GameState } from '@engine/runtime/GameState';
import { GameObjectManager } from '@engine/managers/GameObjectManager';
import { PartyManager } from '@engine/managers/PartyManager';
import { Area } from '@engine/module/area/Area';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';

const CREATURE = 1, DOOR = 8, ALL = 32767;

const thing = (id: number, type: number, x: number, y = 0, extra = {}) => ({
  id, objectType: GameObjectType.GameObject | type, position: new Vector3(x, y, 0), ...extra,
}) as any;
const creature = (id: number, x: number, y = 0, extra = {}) => thing(id, GameObjectType.Creature, x, y, extra);

function makeArea(creatures: any[], doors: any[] = []): Area {
  const area = Object.create(Area.prototype);
  return Object.assign(area, {
    objectType: GameObjectType.GameObject | GameObjectType.Area,
    creatures, doors, items: [], triggers: [], encounters: [], waypoints: [], sounds: [],
    placeables: [], stores: [], areaOfEffects: [], gameObjects: [],
  });
}

const self = (caller: any, more = {}) => ({ caller, objectInSphapeIndex: new Map(), objectInShapeResults: [] as any[], ...more });
const call = (id: number, instance: any, ...args: any[]) => (NWScriptDefK1 as any).Actions[id].action.call(instance, args);
function walk(first: number, instance: any, ...args: any[]): number[] {
  const ids: number[] = [];
  for(let o = call(first, instance, ...args); o && ids.length < 50; o = call(first + 1, instance, ...args)) ids.push(o.id);
  return ids;
}

const previous = { module: GameObjectManager.module, party: PartyManager.party, manager: GameState.GameObjectManager, parties: GameState.PartyManager };
beforeEach(() => {
  PartyManager.party = [];
  GameState.PartyManager = PartyManager as any;
  GameState.GameObjectManager = GameObjectManager as any;
});
afterEach(() => {
  GameObjectManager.module = previous.module;
  PartyManager.party = previous.party;
  GameState.GameObjectManager = previous.manager;
  GameState.PartyManager = previous.parties;
});

describe('First/NextObjectInArea', () => {
  it('gives each creature once, party included, west to east, through to the last', () => {
    const area = makeArea([creature(1, 9), creature(2, 3)], [thing(3, GameObjectType.Door, 1)]);
    PartyManager.party = [creature(4, 5)];
    GameObjectManager.module = { area } as any;
    expect(walk(93, self(undefined), area, CREATURE)).toEqual([2, 4, 1]);
    expect(walk(93, self(undefined), area, CREATURE | DOOR)).toEqual([3, 2, 4, 1]);
    expect(walk(93, self(undefined), area, ALL)).toEqual([3, 2, 4, 1]);
  });

  it('uses the area it is given, else the one the caller is in', () => {
    const here = makeArea([creature(1, 0)]);
    const there = makeArea([creature(2, 0)]);
    GameObjectManager.module = { area: here } as any;
    expect(walk(93, self(undefined), there, CREATURE)).toEqual([2]);
    expect(walk(93, self({ area: there }), undefined, CREATURE)).toEqual([2]);
    expect(walk(93, self(there), undefined, CREATURE)).toEqual([2]);
    expect(walk(93, self(here, { moduleSelf: true }), undefined, CREATURE)).toEqual([]);
  });

  it('skips objects that are already gone', () => {
    const area = makeArea([creature(1, 0, 0, { destroyed: true }), creature(2, 1)]);
    expect(walk(93, self(undefined), area, CREATURE)).toEqual([2]);
  });
});

describe('First/NextObjectInShape', () => {
  const CYLINDER = 0, CONE = 1, SPELLCONE = 3, SPHERE = 4;
  const at = (x: number, y = 0) => ({ position: new Vector3(x, y, 0) });
  const inArea = (...creatures: any[]) => { GameObjectManager.module = { area: makeArea(creatures) } as any; };

  it('goes west to east, not nearest first', () => {
    inArea(creature(1, 2), creature(2, -4), creature(3, 0));
    expect(walk(128, self(undefined), SPHERE, 10, at(1), 0, CREATURE, new Vector3())).toEqual([2, 3, 1]);
  });

  it('ignores the line of sight argument', () => {
    inArea(creature(1, 2));
    const area = GameObjectManager.module.area as any;
    // Any look at the walls would throw here: this area has no rooms.
    area.rooms = undefined;
    expect(walk(128, self(undefined), SPHERE, 10, at(0), 1, CREATURE, new Vector3())).toEqual([1]);
  });

  it('starts spell cylinders and spell cones at the caller, whatever the script says', () => {
    inArea(creature(1, 25), creature(2, 5));
    const caller = { objectType: GameObjectType.GameObject, position: new Vector3(20, 0, 0) };
    for(const shape of [CYLINDER, SPELLCONE]){
      expect(walk(128, self(caller), shape, 10, at(30), 0, CREATURE, new Vector3())).toEqual([1]);
    }
  });

  it('a cylinder is as long as its size, even when the target is further', () => {
    const origin = new Vector3();
    const target = new Vector3(30, 0, 0);
    const inside = (x: number, y: number) => GameObjectManager.isInSpellCylinder(new Vector3(x, y, 0), origin, target, 10);
    expect([inside(9, 1.4), inside(9, 1.6), inside(11, 0), inside(-1, 0)]).toEqual([true, false, false, false]);
  });

  it('a spell cone measures its reach along the axis', () => {
    const inside = (x: number, y: number) => GameObjectManager.isInSpellCone(new Vector3(x, y, 0), new Vector3(), new Vector3(1, 0, 0), 10);
    // 10.9m away but only 9.8m along the axis.
    expect([inside(9.8, 4.8), inside(10.2, 0), inside(5, 4)]).toEqual([true, false, false]);
  });

  it('a plain cone widens with distance from the middle of the map', () => {
    const near = GameObjectManager.isInCone(new Vector3(1, 3, 0), new Vector3(), new Vector3(10, 0, 0), 4);
    const far = GameObjectManager.isInCone(new Vector3(101, 3, 0), new Vector3(100, 0, 0), new Vector3(110, 0, 0), 4);
    expect([near, far]).toEqual([false, true]);
    inArea(creature(1, 101, 3), creature(2, 115));
    expect(walk(128, self(undefined), CONE, 4, at(110), 0, CREATURE, new Vector3(100, 0, 0))).toEqual([1]);
  });
});
