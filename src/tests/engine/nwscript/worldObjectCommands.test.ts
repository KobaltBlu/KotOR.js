/**
 * Jumps, conversations, script-made things, door orders, joining the party,
 * who counts as an enemy, and equipment slots.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { Vector3 } from '@math';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { NWScriptDefK2 } from '@engine/nwscript/NWScriptDefK2';
import { ActionFactory } from '@engine/actions/ActionFactory';
import { ActionQueue } from '@engine/actions/ActionQueue';
import { ActionDropItem } from '@engine/actions/ActionDropItem';
import { Creature } from '@engine/module/creature/Creature';
import { CreatureEquipmentService } from '@engine/module/creature/CreatureEquipmentService';
import { Item } from '@engine/module/Item';
import { Waypoint } from '@engine/module/Waypoint';
import EngineLocation from '@engine/runtime/EngineLocation';
import { GameState } from '@engine/runtime/GameState';
import { ResourceLoader } from '@engine/loaders';
import { FactionManager } from '@engine/managers/FactionManager';
import { PartyManager } from '@engine/managers/PartyManager';
import { Faction } from '@engine/world/Faction';
import * as openWalkLocation from '@engine/pathfinding/openWalkLocation';
import { standCreatedCreature } from '@engine/nwscript/createObject';
import { layItemOnGround } from '@engine/module/groundItem';
import { ActionType } from '@core/enums/actions/ActionType';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { GFFObject } from '@core/resource/GFFObject';
import { GFFField } from '@core/resource/GFFField';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { EngineMode } from '@engine/enums/engine/EngineMode';

const K1 = (NWScriptDefK1 as any).Actions;
const K2 = (NWScriptDefK2 as any).Actions;

const object = (type: number, extra: any = {}): any => ({ objectType: GameObjectType.GameObject | type, ...extra });

const state: any = GameState;
const KEYS = ['ActionFactory', 'PartyManager', 'FactionManager', 'CutsceneManager', 'InventoryManager', 'Module', 'module', 'group', 'TwoDAManager', 'Mode', 'GameKey', 'SOLOMODE'];
let before: any;

beforeEach(() => {
  before = Object.fromEntries(KEYS.map((key) => [key, state[key]]));
  state.ActionFactory = ActionFactory;
  state.PartyManager = PartyManager;
  state.FactionManager = FactionManager;
  state.GameKey = GameEngineType.KOTOR;
  state.Mode = EngineMode.INGAME;
});
afterEach(() => {
  jest.restoreAllMocks();
  for(const key of KEYS) state[key] = before[key];
});

it.each([155, 196, 214, 235, 236, 237, 243, 255, 313, 338, 385, 574, 766])('command %i is shared by both games', (id) => {
  expect(K2[id].action).toBe(K1[id].action);
});

const orders = (who: any): ActionType[] => Array.from(who.actionQueue, (action: any) => action.type);

function mover(commandable = true): any {
  const caller = object(GameObjectType.Creature, {
    id: 5, area: { id: 77 }, getCommadable: () => commandable,
    jumpToObject: Creature.prototype.jumpToObject, jumpToLocation: Creature.prototype.jumpToLocation,
  });
  caller.actionQueue = new ActionQueue();
  caller.actionQueue.setOwner(caller);
  caller.actionQueue.add(new ActionFactory.ActionWait());
  return caller;
}

describe('jumps', () => {
  const location = () => new EngineLocation(1, 2, 3, 0, 1, 0, { id: 99 } as any);

  it('JumpToLocation goes ahead of the waiting orders, ActionJumpToLocation behind them', () => {
    const now = mover(), later = mover();
    K1[313].action.call({ caller: now }, [location()]);
    K1[214].action.call({ caller: later }, [location()]);
    expect(orders(now)).toEqual([ActionType.ActionJumpToPoint, ActionType.ActionWait]);
    expect(orders(later)).toEqual([ActionType.ActionWait, ActionType.ActionJumpToPoint]);
  });

  it('a location jump stays in the area the creature is in and lands in sight of the spot', () => {
    const caller = mover();
    K1[313].action.call({ caller }, [location()]);
    const jump = caller.actionQueue[0];
    expect(jump.parameters[3].value).toBe(77);
    expect(jump.parameters[4].value).toBe(1);
  });

  it('somebody who takes no orders does not jump', () => {
    const caller = mover(false);
    K1[313].action.call({ caller }, [location()]);
    K1[214].action.call({ caller }, [location()]);
    K1[196].action.call({ caller }, [object(GameObjectType.Waypoint), 1]);
    K1[385].action.call({ caller }, [object(GameObjectType.Waypoint), 1]);
    expect(caller.actionQueue).toHaveLength(1);
  });
});

describe('BeginConversation', () => {
  const speaker = () => object(GameObjectType.Creature, { clearAllActions: jest.fn(), setAnimationState: jest.fn() });

  it('is refused while another conversation is going on', () => {
    const start = jest.fn();
    state.CutsceneManager = { active: true, dialog: {}, ended: false, startConversation: start };
    const caller = speaker(), other = speaker();
    expect(K1[255].action.call({ caller }, ['', other])).toBe(0);
    expect(start).not.toHaveBeenCalled();
    expect(caller.clearAllActions).not.toHaveBeenCalled();
  });

  it('stops both sides, but not the player character', () => {
    state.CutsceneManager = { active: false, startConversation: jest.fn() };
    const caller = speaker(), companion = speaker(), player = speaker();
    jest.replaceProperty(PartyManager as any, 'Player', player);
    K1[255].action.call({ caller }, ['', companion]);
    K1[255].action.call({ caller }, ['', player]);
    expect(caller.clearAllActions).toHaveBeenCalledTimes(2);
    expect(companion.clearAllActions).toHaveBeenCalledWith(true);
    expect(player.clearAllActions).not.toHaveBeenCalled();
  });
});

describe('script-made things', () => {
  const area = (): any => ({ attachObject: jest.fn(), areaMap: { addMapNote: jest.fn() } });

  it('a creature stands at the nearest free spot, on the floor', () => {
    jest.spyOn(openWalkLocation, 'findOpenWalkLocation').mockImplementation((_area, _center, out) => { out.set(4, 5, 9); return true; });
    jest.spyOn(openWalkLocation, 'computeHeightAtPoint').mockReturnValue(2);
    const creature: any = { position: new Vector3() };
    standCreatedCreature(creature, area(), new Vector3(1, 1, 1));
    expect(creature.position.toArray()).toEqual([4, 5, 2]);
  });

  it('with nowhere free it stays at the location', () => {
    jest.spyOn(openWalkLocation, 'findOpenWalkLocation').mockImplementation((_area, _center, out) => { out.set(4, 5, 9); return false; });
    jest.spyOn(openWalkLocation, 'computeHeightAtPoint').mockReturnValue(2);
    const creature: any = { position: new Vector3() };
    standCreatedCreature(creature, area(), new Vector3(1, 1, 1));
    expect(creature.position.toArray()).toEqual([1, 1, 2]);
  });

  function templates(){
    const file = new GFFObject();
    file.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, 'Tag')).setValue('made_thing');
    jest.spyOn(ResourceLoader, 'loadCachedResource').mockReturnValue(file.getExportBuffer() as any);
    state.Module = { Area: { Item, Waypoint } };
    state.TwoDAManager = { datatables: new Map() };
    state.group = { placeables: { add: jest.fn() } };
    jest.spyOn(Item.prototype, 'loadModel').mockResolvedValue(undefined as any);
  }

  it.each([[243, (l: any) => [2, 'thing', l, 0]], [766, (l: any) => ['thing', l, 0]]] as [number, (l: any) => any[]][])(
    'command %i hands back an item that is already in the area', (id, args) => {
      templates();
      const here = area();
      state.module = { area: here };
      const item = K1[id].action.call({}, args(new EngineLocation(1, 2, 3, 0, 1, 0)));
      expect(item).toBeInstanceOf(Item);
      expect(here.attachObject).toHaveBeenCalledWith(item);
      expect(item.placedInWorld).toBe(true);
      expect(item.position.toArray()).toEqual([1, 2, 3]);
    });

  it('a waypoint is made but not handed back', () => {
    templates();
    const here = area();
    state.module = { area: here };
    expect(K1[243].action.call({}, [32, 'thing', new EngineLocation(1, 2, 3, 0, 1, 0), 0])).toBeUndefined();
    const made = here.attachObject.mock.calls[0][0];
    expect(made).toBeInstanceOf(Waypoint);
    expect(made.position.toArray()).toEqual([1, 2, 3]);
    expect(made.yOrientation).toBe(1);
  });
});

describe('items on the ground', () => {
  const model = () => ({ userData: {} as any, position: new Vector3(), rotation: { set: jest.fn() } });
  function item(extra: any = {}): any {
    const children: any[] = [];
    return object(GameObjectType.Item, {
      container: { children, parent: null, add: (c: any) => children.push(c) },
      position: new Vector3(7, 8, 0), rotation: {}, xOrientation: 0, yOrientation: 1,
      getTag: () => 'dropped', getCurrentRoom: jest.fn(), load: jest.fn(), baseItem: { rotateOnGround: true }, ...extra,
    });
  }

  it('are drawn through the container that carries their place', async () => {
    const add = jest.fn(), attachObject = jest.fn(), shown = model();
    state.group = { placeables: { add } };
    const thing = item({ loadModel: async () => shown });
    await layItemOnGround(thing, { attachObject } as any);
    expect(attachObject).toHaveBeenCalledWith(thing);
    expect(add).toHaveBeenCalledWith(thing.container);
    expect(thing.container.children).toEqual([shown]);
    expect(shown.rotation.set).toHaveBeenCalledWith(0, Math.PI / 2, 0);
  });

  it('do not appear when taken before the model has loaded', async () => {
    const add = jest.fn();
    state.group = { placeables: { add } };
    const thing = item({ loadModel: async () => { thing.placedInWorld = false; return model(); } });
    await layItemOnGround(thing, { attachObject: jest.fn() } as any);
    expect(add).not.toHaveBeenCalled();
  });

  it('a dropped item lies in the area at once', () => {
    state.group = { placeables: { add: jest.fn() } };
    const thing = item({ loadModel: async (): Promise<any> => undefined, setPossessor: jest.fn(), load: jest.fn() });
    const owner = object(GameObjectType.Creature, {
      area: { attachObject: jest.fn() }, position: new Vector3(1, 1, 0), getFacing: () => 0,
      setAnimationState: jest.fn(), removeItem: () => thing,
    });
    const drop = new ActionDropItem();
    drop.owner = owner;
    drop.getParameter = (() => thing) as any;
    expect(drop.update()).toBe(ActionStatus.COMPLETE);
    expect(owner.area.attachObject).toHaveBeenCalledWith(thing);
  });
});

describe('DoDoorAction', () => {
  const door = () => object(GameObjectType.Door, { id: 30, openDoor: jest.fn(), isDead: () => false });

  it('opening is the next order, not something that happens from afar', () => {
    const caller = mover(), target = door();
    K1[338].action.call({ caller }, [target, 0]);
    expect(target.openDoor).not.toHaveBeenCalled();
    expect(orders(caller)).toEqual([ActionType.ActionOpenDoor, ActionType.ActionWait]);
  });

  it('bashing comes before the walk the door was in the way of', () => {
    const caller = mover(), target = door();
    caller.attackCreature = jest.fn();
    K1[338].action.call({ caller }, [target, 2]);
    expect(caller.actionQueue[0].type).toBe(ActionType.ActionCombat);
    expect(caller.attackCreature).toHaveBeenCalledWith(target);
  });
});

describe('AddPartyMember', () => {
  let add: any;
  const companion = () => object(GameObjectType.Creature);
  const join = (slot: number, who: any) => K1[574].action.call({}, [slot, who]);

  beforeEach(() => {
    jest.replaceProperty(PartyManager as any, 'CurrentMembers', []);
    jest.replaceProperty(PartyManager as any, 'NPCS', { 2: { available: true }, 3: { available: true }, 4: { available: false } });
    jest.replaceProperty(PartyManager as any, 'SwitchedPlayerNPC', -1);
    jest.replaceProperty(PartyManager as any, 'Player', { stealthMode: false } as any);
    add = jest.spyOn(PartyManager, 'AddCreatureToParty').mockImplementation(() => undefined);
    state.SOLOMODE = false;
  });

  it('lets a known companion join', () => {
    const who = companion();
    expect(join(2, who)).toBe(1);
    expect(add).toHaveBeenCalledWith(2, who);
    expect(state.SOLOMODE).toBe(false);
  });

  it('refuses a full party, a member already along, an unknown companion and a bad slot', () => {
    (PartyManager as any).CurrentMembers = [{ memberID: 2 }];
    expect(join(2, companion())).toBe(0);
    expect(join(4, companion())).toBe(0);
    expect(join(-1, companion())).toBe(0);
    (PartyManager as any).CurrentMembers = [{ memberID: 7 }, { memberID: 8 }];
    expect(join(2, companion())).toBe(0);
    expect(add).not.toHaveBeenCalled();
  });

  it("refuses a creature that is another slot's companion", () => {
    const who = companion();
    (PartyManager.NPCS as any)[3].gameObject = who;
    expect(join(2, who)).toBe(0);
    expect(join(3, who)).toBe(1);
  });

  it('only K1 refuses while the player character is switched', () => {
    (PartyManager as any).SwitchedPlayerNPC = 5;
    expect(join(2, companion())).toBe(0);
    state.GameKey = GameEngineType.TSL;
    expect(join(2, companion())).toBe(1);
  });

  it('the first to join a sneaking player waits behind', () => {
    (PartyManager as any).Player = { stealthMode: true };
    join(2, companion());
    expect(state.SOLOMODE).toBe(true);
  });
});

describe('enemy, friend and neutral', () => {
  const factions = [0, 1, 2].map((id) => { const f = new Faction(); f.id = id; f.initReputations(3, 100); return f; });
  const ask = (a: any, b: any) => [235, 236, 237].map((id) => K1[id].action.call({}, [a, b]));
  const being = (type: number, faction: number, extra: any = {}) => object(type, {
    faction: factions[faction], isPartyMember: () => false,
    isHostile(t: any){ return FactionManager.IsHostile(this as any, t); },
    isFriendly(t: any){ return FactionManager.IsFriendly(this as any, t); },
    isNeutral(t: any){ return FactionManager.IsNeutral(this as any, t); }, ...extra,
  });
  beforeEach(() => {
    factions[1].setReputation(2, 0);
    factions[2].setReputation(1, 50);
  });

  it('asks how the first object feels about the second', () => {
    const one = being(GameObjectType.Creature, 1), two = being(GameObjectType.Creature, 2);
    expect(ask(one, two)).toEqual([1, 0, 0]);
    expect(ask(two, one)).toEqual([0, 0, 1]);
  });

  it('a friend is not neutral as well', () => {
    expect(ask(being(GameObjectType.Creature, 1), being(GameObjectType.Creature, 1))).toEqual([0, 1, 0]);
  });

  it('answers for doors and turrets, but an ordinary placeable is never an enemy', () => {
    const two = being(GameObjectType.Creature, 2);
    expect(ask(being(GameObjectType.Door, 1), two)[0]).toBe(1);
    expect(ask(being(GameObjectType.Placeable, 1, { placeableAppearance: { hostile: true } }), two)[0]).toBe(1);
    expect(ask(being(GameObjectType.Placeable, 1, { placeableAppearance: { hostile: false } }), two)[0]).toBe(0);
  });

  it('an invalid first object is nothing, an invalid second one is neutral', () => {
    const one = being(GameObjectType.Creature, 1);
    expect(ask(undefined, one)).toEqual([0, 0, 0]);
    expect(ask(one, undefined)).toEqual([0, 0, 1]);
  });

  it('an area of effect stands for its maker', () => {
    const one = being(GameObjectType.Creature, 1), two = being(GameObjectType.Creature, 2);
    const cloud = being(GameObjectType.AreaEffect, 2, { creator: one });
    expect(ask(cloud, two)[0]).toBe(1);
  });
});

it.each([[0, 'HEAD'], [4, 'RIGHTHAND'], [17, 'HIDE'], [18, 'RIGHTHAND2'], [19, 'LEFTHAND2']])('GetItemInSlot %i is %s', (slot, name) => {
  const worn = {};
  const host: any = { equipment: { [name]: worn } };
  const service = new CreatureEquipmentService(host);
  const creature = object(GameObjectType.Creature, { getItemInSlot: (bit: number) => service.getItemInSlot(bit) });
  expect(K1[155].action.call({}, [slot, creature])).toBe(worn);
  expect(K1[155].action.call({}, [1, creature])).toBeUndefined();
});
