/**
 * Poses that show at once, what a new animation drops from the queue, and what
 * script commands answer about doors, boxes, bystanders and missing objects.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { ModuleCreatureAnimState } from '@core/enums/module/ModuleCreatureAnimState';
import { ModulePlaceableAnimState } from '@core/enums/module/ModulePlaceableAnimState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ActionType } from '@core/enums/actions/ActionType';
import { ActionFactory } from '@engine/actions/ActionFactory';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { NWScriptDefK2 } from '@engine/nwscript/NWScriptDefK2';
import { Creature } from '@engine/module/creature/Creature';
import { Door } from '@engine/module/door/Door';
import { Placeable } from '@engine/module/Placeable';
import { Area } from '@engine/module/area/Area';
import { PartyManager } from '@engine/managers/PartyManager';
import { TalentSpell } from '@engine/talents/TalentSpell';
import { GameState } from '@engine/runtime/GameState';
import { FactionManager } from '@engine/managers/FactionManager';
import { Reputation } from '@engine/world/Reputation';
import { Waypoint } from '@engine/module/Waypoint';
import { NWScriptInstance } from '@engine/nwscript/NWScriptInstance';
import { ScriptHook } from '@core/enums/module/ScriptHook';
import { NWModuleObjectType } from '@core/enums/nwscript/NWModuleObjectType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { GameEffect } from '@engine/effects/GameEffect';
import { EffectHaste } from '@engine/effects/EffectHaste';
import { EventUserDefined } from '@engine/nwscript/events/EventUserDefined';

const K1 = (NWScriptDefK1 as any).Actions;
const K2 = (NWScriptDefK2 as any).Actions;
const state: any = GameState;
const userEvent = (id: number) => {
  const event = new EventUserDefined();
  event.setInt(0, id);
  return event;
};
const KEYS = ['FactionManager', 'GameObjectManager', 'runScriptVar', 'PartyManager', 'ActionFactory', 'TwoDAManager', 'SWRuleSet', 'GameKey', 'module'];
let before: any;
let partyBefore: any;
let nextId = 0x2f0;

const SPEEDS = {
  0: { '2daname': 'PLAYER', walkrate: '3.20', runrate: '5.40' },
  1: { '2daname': 'NOMOVE', walkrate: '0.00', runrate: '0.00' },
  4: { '2daname': 'NORM', walkrate: '1.70', runrate: '5.40' },
  7: { '2daname': 'DEFAULT', walkrate: '1.70', runrate: '5.40' },
};

beforeEach(() => {
  for(const method of ['error', 'log', 'warn'] as const) jest.spyOn(console, method).mockImplementation(() => undefined);
  before = Object.fromEntries(KEYS.map((key) => [key, state[key]]));
  partyBefore = PartyManager.party;
  Object.assign(state, {
    PartyManager, ActionFactory, SWRuleSet: { animations: Array.from({ length: 600 }, (_, index) => ({ index, name: `clip${index}` })) }, GameKey: GameEngineType.KOTOR,
    TwoDAManager: { datatables: new Map([['creaturespeed', { rows: SPEEDS }]]) },
  });
  PartyManager.party = [];
});
afterEach(() => {
  jest.restoreAllMocks();
  for(const key of KEYS) state[key] = before[key];
  PartyManager.party = partyBefore;
});

const give = (object: any): any => { object.id = nextId++; return object; };
const creature = (): any => {
  const it = give(new Creature());
  it.hitPoints = it.currentHitPoints = 50;
  return it;
};
const GAMES = [['K1', K1, GameEngineType.KOTOR], ['TSL', K2, GameEngineType.TSL]] as const;
const run = (actions: any, id: number, caller: any, ...args: any[]) =>
  (actions[id].action ?? K1[id].action).call({ caller, getSpellId: () => -1 }, args);
const wait = () => new ActionFactory.ActionRandomWalk();
const queued = (object: any) => Array.from(object.actionQueue as any[]).map((action) => action.type);

describe.each(GAMES)('%s', (_name, actions, key) => {
  beforeEach(() => { state.GameKey = key; });

  it('PlayAnimation drops the other orders; ActionPlayAnimation waits behind them', () => {
    const it = creature();
    it.actionQueue.add(wait());
    run(actions, 40, it, 100, 1, 0);
    expect(queued(it)).toEqual([ActionType.ActionRandomWalk, ActionType.ActionPlayAnimation]);
    run(actions, 300, it, 101, 1, 0);
    expect(queued(it)).toEqual([ActionType.ActionPlayAnimation]);
    expect(it.actionQueue[0].getParameter(0)).toBe(ModuleCreatureAnimState.HEAD_TURN_RIGHT);
  });

  it.each([40, 300])('command %i with a negative duration shows a looping pose at once and leaves the queue alone', (id) => {
    const it = creature();
    it.actionQueue.add(wait());
    run(actions, id, it, 4, 1, -1);
    expect(it.animationState.index).toBe(ModuleCreatureAnimState.WORSHIP);
    expect(queued(it)).toEqual([ActionType.ActionRandomWalk]);
  });

  it.each([40, 300])('command %i with a negative duration ignores one-shot and placeable numbers', (id) => {
    const it = creature();
    const pose = it.animationState.index;
    run(actions, id, it, 100, 1, -1);
    expect(it.animationState.index).toBe(pose);
    const box = give(new Placeable());
    box.setAnimationState(ModulePlaceableAnimState.OPEN);
    run(actions, id, box, 200, 1, -1);
    expect(box.animStateInfo.currentAnimState).toBe(ModulePlaceableAnimState.OPEN);
    expect(queued(it).concat(queued(box))).toEqual([]);
  });

  it.each([40, 300])('command %i gives no timed order to someone who takes none, but still sets a pose', (id) => {
    const it = creature();
    it.commandable = false;
    it.actionQueue.add(wait());
    run(actions, id, it, 100, 1, 0);
    expect(queued(it)).toEqual([ActionType.ActionRandomWalk]);
    run(actions, id, it, 4, 1, -1);
    expect(it.animationState.index).toBe(ModuleCreatureAnimState.WORSHIP);
  });

  it('a corpse only takes a lying pose', () => {
    const it = creature();
    jest.spyOn(it, 'isDead').mockReturnValue(true);
    const pose = it.animationState.index;
    run(actions, 40, it, 4, 1, -1);
    expect(it.animationState.index).toBe(pose);
    run(actions, 40, it, 30, 1, -1);
    expect(it.animationState.index).toBe(ModuleCreatureAnimState.DEAD_PRONE);
  });

  it('GetIsDead goes by hit points for doors and boxes', () => {
    const answer = (object: any) => run(actions, 140, undefined, object);
    for(const object of [give(new Door()), give(new Placeable())]){
      object.plot = false;
      object.currentHP = 5;
      jest.spyOn(object, 'getHP').mockImplementation(() => object.currentHP);
      expect(answer(object)).toBe(0);
      object.currentHP = 0;
      expect(answer(object)).toBe(1);
      object.plot = true;
      expect(answer(object)).toBe(object instanceof Placeable ? 0 : 1);
    }
    expect(answer(undefined)).toBe(1);
  });

  it('only party members are held by a restricted area', () => {
    const area = Object.assign(Object.create(Area.prototype), { objectType: GameObjectType.Area });
    area.restrictMode = 1;
    state.module = { area };
    const [member, bystander] = [creature(), creature()];
    member.isPM = true;
    expect(run(actions, 83, undefined, member)).toBe(1);
    expect(run(actions, 83, undefined, bystander)).toBe(0);
    expect(run(actions, 83, undefined, undefined)).toBe(0);
  });

  it('a missing object gets an answer instead of ending the script', () => {
    const answer = (id: number) => run(actions, id, undefined, undefined);
    expect([106, 358, 395, 174, 138, 475].map(answer)).toEqual([0, -1, 0, 0, 0, -1]);
    expect(run(actions, 358, undefined, give(new Door()))).toBe(-1);
  });

  it('the movement type is the speed row, whether or not the creature is stunned', () => {
    const it = creature();
    const type = () => run(actions, 566, undefined, it);
    it.walkRate = 7;
    it.creatureAppearance = { moverate: 'NORM' };
    jest.spyOn(it, 'isDebilitated').mockReturnValue(true);
    expect(type()).toBe(4);
    it.walkRate = 1;
    it.isDebilitated.mockReturnValue(false);
    expect(type()).toBe(1);
    expect(run(actions, 566, undefined, undefined)).toBe(1);
  });

  it('the spell target location is where the power landed, even if the target moved on, with the caster\'s facing', () => {
    const [caster, target] = [creature(), creature()];
    caster.rotation.z = Math.PI / 2;
    caster.spellTargetPosition.set(4, 5, 6);
    target.position.set(9, 9, 9);
    const talent = Object.assign(Object.create(TalentSpell.prototype), { objectType: new TalentSpell(-1).objectType, oTarget: target });
    const place = (actions[222].action ?? K1[222].action).call({ caller: caster, talent }, []);
    expect([place.position.x, place.position.y, place.position.z]).toEqual([4, 5, 6]);
    expect(place.rotation.x).toBeCloseTo(-1);
    expect(place.rotation.y).toBeCloseTo(0);
  });

  it('a door remembers who opened it, not who tried it', () => {
    const [opener, tried] = [creature(), creature()];
    const door = give(new Door());
    door.lastUsedBy = tried;
    expect(run(actions, 330, door)).toBeUndefined();
    door.lastObjectOpened = opener;
    expect(run(actions, 330, door)).toBe(opener);
    const box = give(new Placeable());
    box.lastUsedBy = tried;
    expect(run(actions, 330, box)).toBe(tried);
  });

  it('reputation is asked for any two objects, and is neutral without a source', () => {
    state.FactionManager = FactionManager;
    const [door, box] = [give(new Door()), give(new Placeable())];
    const ask = jest.spyOn(FactionManager, 'GetReputation');
    door.faction = { id: 1, reputations: [] };
    box.faction = { id: 2, reputations: [] };
    door.faction.reputations[2] = new Reputation(1, 2, 7);
    expect(run(actions, 208, undefined, door, box)).toBe(7);
    expect(ask).toHaveBeenCalledWith(door, box);
    expect(run(actions, 208, undefined, undefined, box)).toBe(50);
    expect(run(actions, 208, undefined, door, undefined)).toBe(-1);
  });

  it('the event number stays on the object, apart from the number given to ExecuteScript', () => {
    const it = creature();
    const ran: any[] = [];
    it.scripts[ScriptHook.CreatureOnUserDefined] = { run: (caller: any) => ran.push(run(actions, 247, caller)) };
    it.triggerUserDefinedEvent(userEvent(1001));
    expect(ran).toEqual([1001]);
    const started = { run: jest.fn() };
    NWScriptInstance.prototype.executeScript.call({} as any, started as any, {} as any, ['k_ai_master', it, 1006]);
    expect(started.run).toHaveBeenCalledWith(it, 1006);
    expect(run(actions, 565, it)).toBe(1006);
    expect(run(actions, 247, it)).toBe(1001);
    expect(run(actions, 247, undefined)).toBe(-1);
  });

  it('text positions out of range give nothing, or leave the text alone', () => {
    const part = (start: number, count: number) => run(actions, 65, undefined, 'abcdef', start, count);
    expect([part(1, 2), part(2, -1), part(-2, 2), part(6, 1), part(4, 9), part(1, 0)]).toEqual(['bc', 'cdef', '', '', 'ef', '']);
    const insert = (at: number) => run(actions, 64, undefined, 'abc', 'X', at);
    expect([insert(0), insert(2), insert(3), insert(-1)]).toEqual(['Xabc', 'abXc', 'abc', 'abc']);
  });

  it('a door\'s transition target can be a waypoint, and needs a link', () => {
    const waypoint = give(new Waypoint());
    state.GameObjectManager = { GetObjectByTag: (tag: string, _nth: number, type: number) =>
      tag === 'wp_out' && (type & NWModuleObjectType.WAYPOINT) ? waypoint : undefined };
    const door = give(new Door());
    door.linkedTo = 'wp_out';
    for(const [flags, target] of [[0, undefined], [1, waypoint], [2, waypoint]] as const){
      door.linkedToFlags = flags;
      expect(run(actions, 198, undefined, door)).toBe(target);
    }
  });

  it('gold of 0 or less is not given', () => {
    const it = creature();
    it.gold = 50;
    jest.spyOn(it, 'addGold');
    for(const amount of [-20, 0]) run(actions, 322, undefined, it, amount);
    expect(it.addGold).not.toHaveBeenCalled();
    run(actions, 322, undefined, it, 20);
    expect(it.addGold).toHaveBeenCalledWith(20);
  });

  it('IntToHexString is 0x and eight small digits', () => {
    expect(run(actions, 396, undefined, 255)).toBe('0x000000ff');
    expect(run(actions, 396, undefined, -1)).toBe('0xffffffff');
  });

  it('an effect that was removed or never made is not valid', () => {
    const valid = (effect: any) => run(actions, 88, undefined, effect);
    const effect = new EffectHaste();
    expect(valid(effect)).toBe(1);
    effect.setIsExposed(false);
    expect(valid(effect)).toBe(0);
    const failed = new GameEffect();
    failed.type = GameEffectType.EffectInvalidEffect;
    expect([valid(failed), valid(undefined)]).toEqual([0, 0]);
  });

  it('angles are in degrees, and impossible sums give 0', () => {
    const sum = (id: number, ...args: number[]) => run(actions, id, undefined, ...args);
    expect(sum(68, 60)).toBeCloseTo(0.5);
    expect(sum(69, 30)).toBeCloseTo(0.5);
    expect(sum(70, 45)).toBeCloseTo(1);
    expect(sum(71, 0)).toBeCloseTo(90);
    expect(sum(72, 1)).toBeCloseTo(90);
    expect(sum(73, 1)).toBeCloseTo(45);
    expect(sum(76, 9)).toBe(3);
    expect(sum(75, 2, 3)).toBe(8);
    expect([sum(71, 2), sum(72, -2), sum(74, 0), sum(75, 0, -1), sum(76, -4)]).toEqual([0, 0, 0, 0, 0]);
  });

  it('ObjectToString gives the id in hexadecimal', () => {
    const it = creature();
    expect(run(actions, 272, undefined, it)).toBe(it.id.toString(16));
    expect(run(actions, 272, undefined, undefined)).toBe('7f000000');
  });

  it('GetModuleName is the display name, or the file name in TSL', () => {
    state.module = { filename: '005ebo', name: { getValue: () => '003EBO' } };
    expect(run(actions, 561, undefined)).toBe(key === GameEngineType.TSL ? '005ebo' : '003EBO');
  });
});

it('TSL shows any animations.2da row at once; the first game does not', () => {
  for(const [, actions, key] of GAMES){
    state.GameKey = key;
    const it = creature();
    const pose = it.animationState.index;
    run(actions, 40, it, 10270, 1, -1);
    expect(it.animationState.index).toBe(key === GameEngineType.TSL ? 270 : pose);
  }
});
