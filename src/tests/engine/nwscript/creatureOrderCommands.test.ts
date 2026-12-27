/**
 * Equip orders, what scripts can read back about the last event, saves with
 * Evasion, credits taken from somebody, party commands and text to numbers.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { Vector3 } from '@math';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { NWScriptDefK2 } from '@engine/nwscript/NWScriptDefK2';
import { EventSpellCastAt } from '@engine/nwscript/events';
import { ActionFactory } from '@engine/actions/ActionFactory';
import { GameEffectFactory } from '@engine/effects/GameEffectFactory';
import { EventSignalEvent } from '@engine/events/EventSignalEvent';
import { AreaEffect } from '@engine/module/AreaEffect';
import { Creature } from '@engine/module/creature/Creature';
import { Door } from '@engine/module/door/Door';
import { Encounter } from '@engine/module/encounter/Encounter';
import { Item } from '@engine/module/Item';
import { Placeable } from '@engine/module/Placeable';
import { Trigger } from '@engine/module/Trigger';
import { FactionManager } from '@engine/managers/FactionManager';
import { FeedbackMessageManager } from '@engine/managers/FeedbackMessageManager';
import { GameObjectManager } from '@engine/managers/GameObjectManager';
import { PartyManager } from '@engine/managers/PartyManager';
import { GameState } from '@engine/runtime/GameState';
import { CombatActionType } from '@core/enums/combat/CombatActionType';
import { SignalEventType } from '@core/enums/events/SignalEventType';
import { ActionType } from '@core/enums/actions/ActionType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { InventoryDisturbType } from '@core/enums/nwscript/InventoryDisturbType';
import { GFFObject } from '@core/resource/GFFObject';

const K1 = (NWScriptDefK1 as any).Actions;
const K2 = (NWScriptDefK2 as any).Actions;
const state: any = GameState;
const KEYS = ['ActionFactory', 'GameEffectFactory', 'PartyManager', 'GameObjectManager', 'FactionManager', 'FeedbackMessageManager', 'StatusSummaryManager', 'TwoDAManager', 'UINotificationManager', 'Module', 'module', 'group', 'GameKey', 'SOLOMODE', 'NWScript'];
let before: any;
let nextId = 5000;

beforeEach(() => {
  // There is no sound device here, and every object made says so.
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  before = Object.fromEntries(KEYS.map((key) => [key, state[key]]));
  state.ActionFactory = ActionFactory;
  state.GameEffectFactory = GameEffectFactory;
  state.PartyManager = PartyManager;
  state.GameObjectManager = GameObjectManager;
  state.FactionManager = FactionManager;
  state.FeedbackMessageManager = FeedbackMessageManager;
  state.TwoDAManager = { datatables: new Map() };
  state.GameKey = GameEngineType.KOTOR;
  state.NWScript = { Load: (): undefined => undefined };
});
afterEach(() => {
  jest.restoreAllMocks();
  for(const key of KEYS) state[key] = before[key];
});

/** A script of its own, as a later or user-defined event would run. */
const run = (id: number, caller: any, ...args: any[]) => K1[id].action.call({ caller, getSpellId: () => -1 }, args);

const register = <T>(object: T): T => {
  (object as any).id = nextId++;
  GameObjectManager.RegisterObject(object as any);
  return object;
};
const creature = (): any => register(new Creature(new GFFObject()));
const item = (): any => register(new Item(new GFFObject()));

it.each([13, 26, 32, 36, 127, 195, 232, 233, 245, 246, 254, 256, 257, 258, 259, 261, 299, 346, 348, 416, 423, 444, 575])('command %i is shared by both games', (id) => {
  expect(K2[id].action).toBe(K1[id].action);
});

describe('ActionEquipItem', () => {
  const orders = (who: any) => Array.from(who.actionQueue, (action: any) => [action.type, action.getParameter(0), action.getParameter(1)]);
  const wait = (who: any) => { const action = new ActionFactory.ActionWait(); who.actionQueue.add(action); };

  it('waits its turn behind earlier orders', () => {
    const who = creature(), sword = item();
    wait(who);
    run(32, who, sword, 4, 0);
    expect(who.actionQueue).toHaveLength(2);
    expect(orders(who)[1]).toEqual([ActionType.ActionEquipItem, sword, 0x10]);
  });

  it('a second order for the same slot, or the same item, replaces the first', () => {
    const who = creature(), first = item(), second = item();
    run(32, who, first, 4, 0);
    run(32, who, second, 4, 1);
    expect(orders(who)).toEqual([[ActionType.ActionEquipItem, second, 0x10]]);
    expect(who.actionQueue[0].getParameter(2)).toBe(1);
    run(32, who, second, 5, 0);
    expect(orders(who)).toEqual([[ActionType.ActionEquipItem, second, 0x20]]);
  });

  it('leaves an item alone that is already worn, and an uncommandable creature too', () => {
    const who = creature(), sword = item();
    who.equipment.LEFTHAND = sword;
    run(32, who, sword, 4, 0);
    expect(who.actionQueue).toHaveLength(0);
    who.equipment.LEFTHAND = undefined;
    who.setCommadable(false);
    run(32, who, sword, 4, 0);
    expect(who.actionQueue).toHaveLength(0);
  });

  it('in a fight it is part of the round, once, even when instant; armour is refused', () => {
    const who = creature(), first = item(), second = item(), armour = item();
    const said = jest.spyOn(FeedbackMessageManager, 'SendFeedbackMessage').mockImplementation(() => undefined);
    who.combatData.combatState = true;
    who.isPM = true;
    run(32, who, armour, 1, 1);
    expect(said).toHaveBeenCalledTimes(1);
    run(32, who, first, 4, 1);
    run(32, who, second, 4, 1);
    expect(who.actionQueue).toHaveLength(0);
    const planned = who.combatRound.scheduledActionList.filter((action: any) => action.actionType === CombatActionType.ITEM_EQUIP);
    expect(planned.map((action: any) => [action.item, action.inventorySlot])).toEqual([[second, 0x10]]);
  });

  it('only TSL has the second weapon set', () => {
    const who = creature(), sword = item();
    run(32, who, sword, 18, 0);
    expect(who.actionQueue).toHaveLength(0);
    state.GameKey = GameEngineType.TSL;
    run(32, who, sword, 18, 0);
    expect(orders(who)).toEqual([[ActionType.ActionEquipItem, sword, 0x40000]]);
    run(32, who, item(), 20, 0);
    expect(who.actionQueue).toHaveLength(1);
  });
});

it.each([[0, 3], [40, 3], [41, 1], [59, 1], [60, 2], [100, 2]])('good/evil %i is alignment %i', (goodEvil, alignment) => {
  const who = creature();
  who.goodEvil = goodEvil;
  expect(run(127, who, who)).toBe(alignment);
  expect(run(127, who, undefined)).toBe(-1);
});

describe('what the last event was about', () => {
  it('attacker and damager are known for doors and placeables too', () => {
    const foe = creature();
    for(const target of [new Door(new GFFObject()), new Placeable(new GFFObject())] as any[]){
      target.combatData.lastAttacker = foe;
      target.combatData.lastDamager = foe;
      expect(run(36, foe, target)).toBe(foe);
      expect(run(346, target)).toBe(foe);
    }
  });

  it('noticing somebody is remembered without an OnNotice script, one kind at a time', () => {
    const who = creature(), other = creature();
    const kinds = () => [257, 258, 259, 261].map((id) => run(id, who));
    expect([run(256, who), kinds()]).toEqual([undefined, [0, 0, 0, 0]]);
    who.notifyPerceptionHeardObject(other, true);
    expect(run(256, who)).toBe(other);
    expect(kinds()).toEqual([1, 0, 0, 0]);
    who.notifyPerceptionSeenObject(other, true);
    expect(kinds()).toEqual([0, 0, 1, 0]);
    who.notifyPerceptionSeenObject(other, false);
    expect(kinds()).toEqual([0, 0, 0, 1]);
    who.notifyPerceptionHeardObject(other, false);
    expect(kinds()).toEqual([0, 1, 0, 0]);
  });

  it('who spoke, and the pattern heard', () => {
    const speaker = creature(), listener = creature(), door: any = new Door(new GFFObject());
    listener.onDialog(speaker, 1007);
    door.onDialog(speaker, 1009);
    expect([run(254, listener), run(195, listener)]).toEqual([speaker, 1007]);
    // Only creatures know who spoke.
    expect([run(254, door), run(195, door)]).toEqual([undefined, 1009]);
  });

  const spellAt = (caster: any, spell: number, harmful: boolean) => {
    const event = new EventSpellCastAt();
    event.setObject(0, caster);
    event.setInt(0, spell);
    event.setInt(1, harmful ? 1 : 0);
    return event;
  };

  it('the last power, its caster and whether it was harmful', () => {
    const who = creature(), caster = creature();
    expect([run(245, who), run(246, who), run(423, who)]).toEqual([undefined, -1, 0]);
    who.scriptEventHandler(spellAt(caster, 9, false));
    expect([run(245, who), run(246, who), run(423, who)]).toEqual([caster, 9, 0]);
  });

  it('a creature is told who made a lingering area power, a placeable gets the area itself', () => {
    const who = creature(), box: any = new Placeable(new GFFObject()), caster = creature();
    const cloud: any = register(new AreaEffect(new GFFObject()));
    cloud.creator = caster;
    who.scriptEventHandler(spellAt(cloud, 4, true));
    box.scriptEventHandler(spellAt(cloud, 4, true));
    expect([run(245, who), run(423, who)]).toEqual([caster, 1]);
    expect(run(245, box)).toBe(cloud);
  });

  it('who left a trigger, an area effect or an encounter', () => {
    const leaver = creature();
    for(const place of [new Trigger(new GFFObject()), new AreaEffect(new GFFObject())] as any[]){
      const event = new EventSignalEvent();
      event.setCaller(leaver);
      event.setObject(register(place));
      event.eventType = SignalEventType.OnObjectExit;
      event.execute();
      expect(run(26, place)).toBe(leaver);
    }
    const encounter: any = new Encounter(new GFFObject());
    encounter.onExit(leaver);
    expect(run(26, encounter)).toBe(leaver);
  });

  it('who last reached into a container', () => {
    const box: any = new Placeable(new GFFObject()), thief = creature();
    box.signalInventoryDisturbed(InventoryDisturbType.REMOVED, item(), thief);
    expect(run(348, box)).toBe(thief);
  });
});

describe('GetReflexAdjustedDamage', () => {
  const damage = (game: GameEngineType, evasion: boolean, saved: boolean) => {
    state.GameKey = game;
    const who = creature();
    jest.spyOn(who, 'reflexSave').mockReturnValue(saved ? 1 : 0);
    jest.spyOn(who, 'getHasFeat').mockImplementation((id: any) => evasion && id === 125);
    const added = jest.spyOn(who, 'addEffect').mockImplementation(() => undefined);
    return [run(299, who, 21, who, 15, 0, undefined), added.mock.calls.length];
  };

  it('a save halves it; with Evasion TSL leaves nothing', () => {
    expect(damage(GameEngineType.TSL, true, true)).toEqual([0, 1]);
    expect(damage(GameEngineType.TSL, true, false)).toEqual([21, 0]);
    expect(damage(GameEngineType.TSL, false, true)).toEqual([10, 1]);
    expect(damage(GameEngineType.KOTOR, true, true)).toEqual([10, 1]);
  });
});

it('SoundObjectSetPosition moves the sound to the vector', () => {
  const sound: any = { objectType: GameObjectType.GameObject | GameObjectType.Sound, setPosition: jest.fn() };
  run(416, undefined, sound, new Vector3(1, 2, 3));
  expect(sound.setPosition).toHaveBeenCalledWith(1, 2, 3);
});

it.each([['12', 12], ['  -7abc', -7], ['+3', 3], ['0x1F', 0], ['', 0], ['abc', 0], ['4.9', 4]])('StringToInt(%j) is %i', (text, value) => {
  expect(Object.is(run(232, undefined, text), value)).toBe(true);
});

it.each([['1.5', 1.5], [' -.25x', -0.25], ['2e2', 200], ['3.', 3], ['', 0], ['abc', 0], ['Infinity', 0]])('StringToFloat(%j) is %d', (text, value) => {
  expect(run(233, undefined, text)).toBe(value);
});

describe('TakeGoldFromCreature', () => {
  const rich = (gold: number) => Object.assign(creature(), { gold });

  it('gives the caller no more than the other one has', () => {
    const from = rich(30), to = rich(5);
    run(444, to, 100, from, 0);
    expect([from.gold, to.gold]).toEqual([0, 35]);
    run(444, to, 100, from, 0);
    run(444, from, -10, to, 0);
    expect([from.gold, to.gold]).toEqual([0, 35]);
  });

  it('destroyed credits go to nobody', () => {
    const from = rich(30), to = rich(5);
    run(444, to, 10, from, 1);
    expect([from.gold, to.gold]).toEqual([20, 5]);
  });

  it('the party pays from its purse and is told what it paid', () => {
    const gold = PartyManager.Gold, member = creature(), to = rich(0);
    const told = jest.fn();
    state.StatusSummaryManager = { UpdateStatus: told };
    state.UINotificationManager ??= { EnableUINotificationIconType: jest.fn() };
    member.isPM = true;
    try {
      PartyManager.Gold = 50;
      run(444, to, 80, member, 0);
      expect([PartyManager.Gold, to.gold]).toEqual([0, 50]);
      expect(told).toHaveBeenCalledWith(expect.anything(), -50);
    } finally {
      PartyManager.Gold = gold;
    }
  });

  it('a container gets a credits item of that size', () => {
    const from = rich(30), box: any = new Placeable(new GFFObject());
    const credits = { setStackSize: jest.fn() };
    const load = jest.fn((_resRef: string) => credits);
    state.Module = { Area: { Item: { FromResRef: load } } };
    const put = jest.spyOn(box, 'addItem').mockImplementation(() => undefined);
    run(444, box, 20, from, 0);
    expect(put).not.toHaveBeenCalled();
    box.hasInventory = true;
    run(444, box, 20, from, 0);
    expect(load).toHaveBeenCalledWith('g_i_credits001');
    expect(credits.setStackSize).toHaveBeenCalledWith(10);
    expect(put).toHaveBeenCalledWith(credits);
  });
});

describe('party commands', () => {
  let party: any[], members: any[], npcs: any, player: any, switched: number;
  let pc: any, bastila: any, carth: any;

  beforeEach(() => {
    ({ party, CurrentMembers: members, NPCS: npcs, Player: player, SwitchedPlayerNPC: switched } = PartyManager as any);
    state.module = { area: { creatures: [], attachObject: jest.fn() }, aiScheduler: { setAILevel: jest.fn(), addObject: jest.fn() } };
    state.group = { creatures: { add: jest.fn() }, party: { add: jest.fn() } };
    PartyManager.party = [];
    PartyManager.CurrentMembers = [];
    PartyManager.SwitchedPlayerNPC = -1;
    PartyManager.NPCS = { 0: { available: true }, 2: { available: true }, 3: { available: true } } as any;
    [pc, bastila, carth] = [creature(), creature(), creature()];
    pc.isPlayer = true;
    pc.npcId = -1;
    PartyManager.Player = pc;
    PartyManager.party.push(pc);
    PartyManager.AddCreatureToParty(0, bastila);
    PartyManager.AddCreatureToParty(2, carth);
  });
  afterEach(() => {
    Object.assign(PartyManager, { party, CurrentMembers: members, NPCS: npcs, Player: player, SwitchedPlayerNPC: switched });
  });

  it('SetPartyLeader puts a member in front, and says no for somebody who is not along', () => {
    const lead = jest.spyOn(PartyManager, 'SwitchLeaderAtIndex');
    expect(run(13, pc, 2)).toBe(1);
    expect(PartyManager.party[0]).toBe(carth);
    expect(run(13, pc, 2)).toBe(1);
    expect(run(13, pc, 3)).toBe(0);
    expect(PartyManager.party[0]).toBe(carth);
    expect(lead).toHaveBeenCalledTimes(1);
  });

  it('SetPartyLeader(-1) brings back the player character and nobody else', () => {
    run(13, pc, 0);
    pc.isRaisable = false;
    const down = [pc, bastila, carth].map((member) => {
      jest.spyOn(member, 'isDead').mockReturnValue(true);
      return jest.spyOn(member, 'addEffect').mockImplementation(() => undefined);
    });
    expect(run(13, pc, -1)).toBe(1);
    expect(PartyManager.party[0]).toBe(pc);
    expect(down.map((added) => added.mock.calls.length)).toEqual([1, 0, 0]);
    expect(down[0].mock.calls[0][0]).toBeInstanceOf(GameEffectFactory.EffectResurrection);
    expect(pc.isRaisable).toBe(true);
  });

  it('RemovePartyMember sends an available companion away once', () => {
    expect(run(575, pc, 0)).toBe(1);
    expect(PartyManager.party).toEqual([pc, carth]);
    expect(run(575, pc, 0)).toBe(0);
  });

  it('RemovePartyMember clears the effects of a companion who only stands nearby', () => {
    const near = creature();
    PartyManager.NPCS[3].gameObject = near;
    const cleared = jest.spyOn(near, 'clearAllEffects');
    expect(run(575, pc, 3)).toBe(0);
    expect(cleared).toHaveBeenCalledTimes(1);
  });

  it('RemovePartyMember does nothing for an unavailable companion or, in K1, while a companion is played', () => {
    PartyManager.NPCS[0].available = false;
    expect(run(575, pc, 0)).toBe(0);
    PartyManager.SwitchedPlayerNPC = 2;
    expect(run(575, pc, 2)).toBe(0);
    expect(PartyManager.party).toHaveLength(3);
    state.GameKey = GameEngineType.TSL;
    jest.spyOn(PartyManager, 'SavePartyMember').mockImplementation((async (): Promise<void> => undefined) as any);
    expect(run(575, pc, 2)).toBe(1);
  });
});
