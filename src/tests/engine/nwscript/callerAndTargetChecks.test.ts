/**
 * What script commands check about their caller and target, and what they
 * report about doors, placeables, areas and creatures.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { Vector3 } from '@math';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { NWScriptDefK2 } from '@engine/nwscript/NWScriptDefK2';
import { ActionFactory } from '@engine/actions/ActionFactory';
import { CreatureClass } from '@engine/combat/CreatureClass';
import { GameEffectFactory } from '@engine/effects/GameEffectFactory';
import { EventSignalEvent } from '@engine/events/EventSignalEvent';
import { Area } from '@engine/module/area/Area';
import { Creature } from '@engine/module/creature/Creature';
import { Door } from '@engine/module/door/Door';
import { Item } from '@engine/module/Item';
import { Module } from '@engine/module/Module';
import { Placeable } from '@engine/module/Placeable';
import { Trigger } from '@engine/module/Trigger';
import { FactionManager } from '@engine/managers/FactionManager';
import { CutsceneManager } from '@engine/managers/CutsceneManager';
import { GameObjectManager } from '@engine/managers/GameObjectManager';
import { PartyManager } from '@engine/managers/PartyManager';
import { ResourceLoader } from '@engine/loaders';
import { applySwoopPlayerForce } from '@engine/module/minigame/swoopScriptPhysics';
import { GameState } from '@engine/runtime/GameState';
import { TalentSkill } from '@engine/talents/TalentSkill';
import { TalentSpell } from '@engine/talents/TalentSpell';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { SignalEventType } from '@core/enums/events/SignalEventType';
import { ActionType } from '@core/enums/actions/ActionType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameEffectSetStateType } from '@core/enums/effects/GameEffectSetStateType';
import { ModuleDoorOpenState } from '@core/enums/module/ModuleDoorOpenState';
import { ModulePlaceableState } from '@core/enums/module/ModulePlaceableState';
import { GFFObject } from '@core/resource/GFFObject';

const K1 = (NWScriptDefK1 as any).Actions;
const K2 = (NWScriptDefK2 as any).Actions;
const state: any = GameState;
const KEYS = ['PartyManager', 'FactionManager', 'FeedbackMessageManager', 'StatusSummaryManager', 'InventoryManager', 'GameEffectFactory', 'GameObjectManager', 'TwoDAManager', 'CutsceneManager', 'ActionFactory', 'TalentSkill', 'TalentSpell', 'Module', 'module', 'GameKey', 'Mode'];
let before: any;
let partyBefore: any;
let area: any;
let nextId = 9700;

beforeEach(() => {
  for(const method of ['error', 'log', 'warn'] as const) jest.spyOn(console, method).mockImplementation(() => undefined);
  before = Object.fromEntries(KEYS.map((key) => [key, state[key]]));
  partyBefore = [PartyManager.party, PartyManager.Player];
  Object.assign(state, {
    PartyManager, FactionManager, GameObjectManager, CutsceneManager, ActionFactory, GameEffectFactory, TalentSkill, TalentSpell, Module,
    TwoDAManager: { datatables: new Map() },
    FeedbackMessageManager: { AddMessage: jest.fn(), GetFeedbackTypeEnabled: () => false },
    GameKey: GameEngineType.KOTOR,
    Mode: EngineMode.INGAME,
  });
  PartyManager.party = [];
  area = new Area('test', new GFFObject(), new GFFObject());
  state.module = { area, readyToProcessEvents: true, isObjectInLimbo: () => false, addEvent: jest.fn() };
});
afterEach(() => {
  jest.restoreAllMocks();
  for(const key of KEYS) state[key] = before[key];
  [PartyManager.party, PartyManager.Player] = partyBefore;
  Object.assign(CutsceneManager, { active: false, dialog: undefined, ended: false, paused: false, owner: undefined, listener: undefined, leaderShownForReplies: false });
});

const place = (object: any): any => {
  object.id = nextId++;
  object.area = area;
  return object;
};
const creature = (): any => {
  const c = place(new Creature(new GFFObject()));
  c.hitPoints = c.currentHitPoints = 50;
  c.getMaxHP = () => 50;
  return c;
};
const down = (c: any) => { c.currentHitPoints = 0; c.getHP = () => 0; return c; };
const call = (table: any, id: number, caller: any, ...args: any[]) => table[id].action.call({ caller }, args);
const run = (id: number, caller: any, ...args: any[]) => call(K1, id, caller, ...args);
const queued = (object: any) => Array.from(object.actionQueue as any[], (action) => action.type);

describe('who may be given an action', () => {
  it('only party members follow the leader', () => {
    const c = creature();
    run(730, c);
    expect(queued(c)).toEqual([]);
    c.isPM = true;
    run(730, c);
    expect(queued(c)).toEqual([ActionType.ActionFollowLeader]);
  });

  it('only creatures bark, and not during a conversation', () => {
    const c = creature(), corpse = place(new Placeable(new GFFObject()));
    run(700, corpse, 1075);
    expect(queued(corpse)).toEqual([]);
    state.Mode = EngineMode.DIALOG;
    run(700, c, 1075);
    expect(queued(c)).toEqual([]);
    state.Mode = EngineMode.INGAME;
    run(700, c, 1075);
    expect(queued(c)).toEqual([ActionType.ActionBarkString]);
  });

  it('a power has to be known unless the script cheats', () => {
    const c = creature(), target = creature(), jedi: any = new CreatureClass(3);
    c.hasForcePointsFor = () => true;
    c.classes = [jedi];
    const cast = (cheat: number, at: any) => {
      c.actionQueue.clear();
      run(48, c, 9, at, 1, cheat, 0, 0, 0);
      return c.actionQueue.length;
    };
    expect(cast(0, target)).toBe(0);
    expect(cast(1, target)).toBe(1);
    jedi.spells = [{ id: 9 }];
    expect(cast(0, target)).toBe(1);
    expect(cast(1, undefined)).toBe(0);
    c.hasForcePointsFor = () => false;
    expect(cast(0, target)).toBe(0);
  });
});

describe('ActionUseSkill with Stealth', () => {
  const STEALTH = 2;
  const sneaker = () => {
    const c = creature();
    c.getCanUseSkill = () => true;
    c.stealthVisuals.setState = jest.fn();
    return c;
  };

  it('goes in and out of stealth without a field generator', () => {
    const c = sneaker();
    run(288, c, STEALTH, c, 0);
    expect(c.stealthMode).toBe(true);
    run(288, c, STEALTH, c, 0);
    expect(c.stealthMode).toBe(false);
  });

  it('is refused untrained, in combat and when down', () => {
    const untrained = sneaker(), fighting = sneaker(), dead = down(sneaker());
    untrained.getCanUseSkill = () => false;
    fighting.combatData.combatState = true;
    for(const c of [untrained, fighting, dead]){
      run(288, c, STEALTH, c, 0);
      expect(!!c.stealthMode).toBe(false);
    }
  });
});

describe('ActionPauseConversation', () => {
  for(const [game, table] of [['K1', K1], ['TSL', K2]] as const){
    it('stops the conversation when the caller is down in ' + game, () => {
      const pause = jest.spyOn(CutsceneManager, 'pauseConversation').mockImplementation(() => undefined);
      const end = jest.spyOn(CutsceneManager, 'endConversation').mockImplementation(() => undefined);
      const c = creature();
      Object.assign(CutsceneManager, { active: true, owner: c });
      call(table, 205, c);
      expect([pause.mock.calls.length, end.mock.calls.length]).toEqual([1, 0]);
      down(c);
      call(table, 205, c);
      expect([pause.mock.calls.length, end.mock.calls.length]).toEqual([1, 1]);
      call(table, 205, down(creature()));
      expect([pause.mock.calls.length, end.mock.calls.length]).toEqual([1, 1]);
    });
  }
});

describe('ActionStartConversation with bUseLeader in K1', () => {
  it('shows the party leader for the replies of that conversation only', () => {
    const pc = creature(), leader = creature(), door = place(new Door(new GFFObject()));
    pc.isPlayer = true;
    PartyManager.party = [leader, pc];
    PartyManager.Player = pc;
    leader.isDead = pc.isDead = door.isDead = () => false;
    leader.onDialog = () => { CutsceneManager.conversationEpoch++; };
    const start = (useLeader: number) => {
      door.actionQueue.clear();
      run(204, door, leader, '', 0, 0, 1, '', '', '', '', '', '', useLeader);
      const action = door.actionQueue[0];
      action.getParameter = ((get) => (i: number) => i === 0 ? leader : get.call(action, i))(action.getParameter);
      action.update(0);
      return CutsceneManager.leaderShownForReplies;
    };
    expect(start(1)).toBe(true);
    expect(start(0)).toBe(false);
  });
});

describe('ChangeToStandardFaction', () => {
  it('moves a placeable to the faction', () => {
    const faction: any = { id: 5 };
    jest.spyOn(FactionManager.factions, 'get').mockImplementation((id: any) => id === 5 ? faction : undefined);
    const captive = place(new Placeable(new GFFObject()));
    captive.faction = { id: 1 };
    captive.factionId = 1;
    run(412, captive, captive, 99);
    expect(captive.factionId).toBe(1);
    run(412, captive, captive, 5);
    expect([captive.factionId, captive.faction]).toEqual([5, faction]);
  });
});

describe('CreateItemOnObject', () => {
  it('needs a holder and a count, and keeps to the stack limit', () => {
    jest.spyOn(ResourceLoader, 'loadCachedResource').mockImplementation(() => new GFFObject().getExportBuffer() as any);
    jest.spyOn(Item.prototype, 'load').mockImplementation(function(this: any){ this.baseItem = { stacking: 10 }; return true; } as any);
    jest.spyOn(GameObjectManager, 'RegisterObject').mockImplementation(jest.fn() as any);
    const chest = place(new Placeable(new GFFObject()));
    expect(run(31, chest, 'g_i_medeqpmnt01', undefined, 1)).toBeUndefined();
    expect(run(31, chest, 'g_i_medeqpmnt01', place(new Door(new GFFObject())), 1)).toBeUndefined();
    expect(run(31, chest, 'g_i_medeqpmnt01', chest, 0)).toBeUndefined();
    expect(run(31, chest, 'g_i_medeqpmnt01', chest, 50).getStackSize()).toBe(10);
    expect(chest.inventory).toHaveLength(1);
    // The script uses the new item on its next line, so it can't arrive later.
    expect(run(31, chest, 'g_i_medeqpmnt01', chest, 1)).toBeInstanceOf(Item);
  });
});

describe('what the reporting commands answer', () => {
  it('GetIsOpen: a destroyed door is open, a destroyed placeable is not', () => {
    const door = place(new Door(new GFFObject())), chest = place(new Placeable(new GFFObject()));
    const doorAnswers = [ModuleDoorOpenState.CLOSED, ModuleDoorOpenState.OPEN1, ModuleDoorOpenState.OPEN2, ModuleDoorOpenState.DESTROYED]
      .map((open) => { door.openState = open; return run(443, door, door); });
    expect(doorAnswers).toEqual([0, 1, 1, 1]);
    const chestAnswers = [ModulePlaceableState.CLOSED, ModulePlaceableState.OPEN, ModulePlaceableState.DEAD]
      .map((open) => { chest.setOpenState(open); return run(443, chest, chest); });
    expect(chestAnswers).toEqual([0, 1, 0]);
  });

  it('GetArea: nothing for an object that is not there or not in an area', () => {
    const c = creature();
    expect(run(24, c, c)).toBe(area);
    expect(run(24, c, area)).toBe(area);
    c.area = undefined;
    expect(run(24, c, c)).toBeUndefined();
    expect(run(24, c, undefined)).toBeUndefined();
  });

  it('GetEnteringObject: the last one in, for every script of the trigger', () => {
    const trigger = place(new Trigger(new GFFObject())), walker = creature(), other = creature();
    const event = new EventSignalEvent();
    event.eventType = SignalEventType.OnObjectEnter;
    event.setCaller(walker);
    event.setObject(trigger);
    event.execute();
    expect(run(25, trigger)).toBe(walker);
    expect(run(25, other)).toBeUndefined();
  });

  it('GetIsDebilitated: confusion does not count in TSL, a downed member does', () => {
    const c = creature();
    const answers = (game: GameEngineType) => {
      state.GameKey = game;
      return [0, GameEffectSetStateType.CONFUSED, GameEffectSetStateType.DROID_CONFUSED, GameEffectSetStateType.SLEEP].map((set) => {
        c.effects = set ? [{ type: 0, applied: true, getInt: () => set }] : [];
        jest.spyOn(c, 'getDebilitatedState').mockReturnValue(set);
        return run(732, c, c);
      });
    };
    expect(answers(GameEngineType.KOTOR)).toEqual([0, 1, 1, 1]);
    expect(answers(GameEngineType.TSL)).toEqual([0, 0, 0, 1]);
    c.effects = [];
    jest.spyOn(c, 'getDebilitatedState').mockReturnValue(0);
    down(c);
    expect(run(732, c, c)).toBe(0);
    c.isPM = true;
    expect(run(732, c, c)).toBe(1);
  });
});

describe('TSL', () => {
  it('CreatureFlourishWeapon waits a second before the next one', () => {
    const c = creature();
    const flourish = jest.spyOn(c.combatService, 'flourish').mockImplementation(() => undefined);
    const ask = () => { call(K2, 847, c, c); return flourish.mock.calls.length; };
    expect([ask(), ask()]).toEqual([1, 1]);
    c.updateExcitedDuration(0.9);
    expect(ask()).toBe(1);
    c.updateExcitedDuration(0.2);
    expect(ask()).toBe(2);
    c.updateExcitedDuration(2);
    down(c);
    expect(ask()).toBe(2);
  });

  it('SWMG_PlayerApplyForce also replaces the lateral acceleration', () => {
    const race: any = { setJumpSpeed: jest.fn(), lateralAccel: 60, player: { accel_lateral_secs: 60 } };
    applySwoopPlayerForce(race, new Vector3(30, 0, 5));
    expect([race.lateralAccel, race.player.accel_lateral_secs]).toEqual([30, 30]);
    applySwoopPlayerForce(race, new Vector3(0, 0, 30));
    expect(race.lateralAccel).toBe(0);
    expect(race.setJumpSpeed).toHaveBeenLastCalledWith(30);
  });

  it('SetForceAlwaysUpdate lets a creature be seen from any distance', () => {
    const watcher = creature(), far = creature();
    area.creatures.push(watcher, far);
    watcher.hasLineOfSight = watcher.doSpotDetection = () => true;
    watcher.isDead = far.isDead = () => false;
    watcher.spawned = true;
    far.position.set(300, 0, 0);
    const sees = () => {
      jest.spyOn(watcher, 'notifyPerceptionSeenObject').mockClear();
      watcher.perceptionTimer = 4;
      watcher.updatePerceptionList();
      return (watcher.notifyPerceptionSeenObject as any).mock.calls.some(([who, seen]: any) => who === far && seen);
    };
    expect(sees()).toBe(false);
    call(K2, 862, watcher, far, 1);
    expect(sees()).toBe(true);
  });
});
