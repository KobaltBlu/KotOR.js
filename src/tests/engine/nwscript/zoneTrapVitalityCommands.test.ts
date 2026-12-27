/**
 * Stealth XP, subrace, maximum vitality, barks, effect loops, the objects in a
 * trigger or area of effect, music volume, and disabling traps.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { Vector3 } from '@math';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { NWScriptDefK2 } from '@engine/nwscript/NWScriptDefK2';
import { AudioEngine } from '@engine/audio/AudioEngine';
import { GameEventFactory } from '@engine/events/GameEventFactory';
import { GameEffectFactory } from '@engine/effects/GameEffectFactory';
import { Area } from '@engine/module/area/Area';
import { AreaEffect } from '@engine/module/AreaEffect';
import { Creature } from '@engine/module/creature/Creature';
import { Encounter } from '@engine/module/encounter/Encounter';
import { ModuleTimeManager } from '@engine/module/ModuleTimeManager';
import { Placeable } from '@engine/module/Placeable';
import { Trigger } from '@engine/module/Trigger';
import { AIScheduler } from '@engine/runtime/AIScheduler';
import { GameObjectManager } from '@engine/managers/GameObjectManager';
import { PartyManager } from '@engine/managers/PartyManager';
import { StatusUpdate } from '@engine/rules/StatusSummary';
import { GameState } from '@engine/runtime/GameState';
import { GameEffectDurationType } from '@core/enums/effects/GameEffectDurationType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ModuleTriggerType } from '@core/enums/module/ModuleTriggerType';
import { ScriptHook } from '@core/enums/module/ScriptHook';
import { GFFObject } from '@core/resource/GFFObject';

const K1 = (NWScriptDefK1 as any).Actions;
const K2 = (NWScriptDefK2 as any).Actions;
const state: any = GameState;
const KEYS = ['PartyManager', 'GameObjectManager', 'GameEventFactory', 'GameEffectFactory', 'StatusSummaryManager', 'MenuManager', 'TwoDAManager', 'CutsceneManager', 'module', 'GameKey'];
const CREATURE = 1, PLACEABLE = 64, ALL = 0x7fff;
let before: any;
let partyBefore: any;
let area: any;
let nextId = 8100;

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  before = Object.fromEntries(KEYS.map((key) => [key, state[key]]));
  partyBefore = [PartyManager.party, PartyManager.Player];
  state.PartyManager = PartyManager;
  state.GameObjectManager = GameObjectManager;
  state.GameEventFactory = GameEventFactory;
  state.GameEffectFactory = GameEffectFactory;
  state.StatusSummaryManager = { UpdateStatus: jest.fn() };
  state.TwoDAManager = { datatables: new Map() };
  state.GameKey = GameEngineType.KOTOR;
  PartyManager.party = [];
  area = new Area('test', new GFFObject(), new GFFObject());
  const eventQueue: any[] = [];
  state.module = { area, eventQueue, aiScheduler: new AIScheduler(), timeManager: new ModuleTimeManager(), addEvent: (event: any) => eventQueue.push(event) };
});
afterEach(() => {
  jest.restoreAllMocks();
  for(const key of KEYS) state[key] = before[key];
  [PartyManager.party, PartyManager.Player] = partyBefore;
});

const run = (id: number, caller: any, ...args: any[]) => K1[id].action.call({ caller, getSpellId: () => -1 }, args);
const place = <T>(object: T, list: string, x = 0, y = 0): T => {
  const o = object as any;
  o.id = nextId++;
  o.position.set(x, y, 0);
  o.area = area;
  area[list].push(o);
  GameObjectManager.RegisterObject(o);
  return object;
};
const creature = (x = 0, y = 0, hp = 10): any => {
  const c: any = place(new Creature(new GFFObject()), 'creatures', x, y);
  c.hitPoints = c.currentHitPoints = hp;
  return c;
};
const square = (x0: number, y0: number, x1: number, y1: number) =>
  [new Vector3(x0, y0, 0), new Vector3(x1, y0, 0), new Vector3(x1, y1, 0), new Vector3(x0, y1, 0)];
const trigger = (vertices = square(-5, -5, 5, 5)): any => {
  const t: any = place(new Trigger(), 'triggers');
  t.type = ModuleTriggerType.GENERIC;
  t.vertices = vertices;
  t.buildGeometry();
  return t;
};
const residents = (zone: any, type = CREATURE): any[] => {
  const found: any[] = [];
  for(let o = run(262, zone, zone, type, 0); o && found.length < 20; o = run(263, zone, zone, type, 0)) found.push(o);
  return found;
};
const runEvents = () => state.module.aiScheduler.drainDueEvents();

it.each([85, 86, 262, 263, 480, 497, 555, 586, 758, 765])('command %i is shared by both games', (id) => {
  expect(K2[id].action ?? K1[id].action).toBe(K1[id].action);
});

describe('AwardStealthXP', () => {
  it('pays the whole party through the named creature, once', () => {
    const giveXP = jest.spyOn(PartyManager, 'GiveXP').mockImplementation(() => undefined as any);
    const named = creature();
    area.stealthXP = 350;
    area.stealthXPEnabled = true;
    run(480, undefined, named);
    run(480, undefined, named);
    expect(giveXP.mock.calls).toEqual([[350, false]]);
    expect(state.StatusSummaryManager.UpdateStatus.mock.calls).toEqual([[StatusUpdate.STEALTH_XP, 350]]);
    expect([area.stealthXP, !!area.stealthXPEnabled]).toEqual([0, false]);
  });

  it('keeps the award when no creature is named', () => {
    const giveXP = jest.spyOn(PartyManager, 'GiveXP').mockImplementation(() => undefined as any);
    area.stealthXP = 350;
    area.stealthXPEnabled = true;
    run(480, undefined, undefined);
    run(480, undefined, trigger());
    expect(giveXP).not.toHaveBeenCalled();
    expect(area.stealthXP).toBe(350);
  });
});

it('GetSubRace gives the subrace from the creature\'s file', () => {
  const wookiee = creature();
  wookiee.subraceIndex = 1;
  expect(run(497, undefined, wookiee)).toBe(1);
  expect(run(497, undefined, trigger())).toBe(0);
});

describe('SetMaxHitPoints', () => {
  it('leaves a creature at its new maximum, Constitution included', () => {
    const c = creature(0, 0, 20);
    c.classes = [{ level: 4 }];
    c.getCON = () => 14;
    c.getHasFeat = () => false;
    c.currentHitPoints = 3;
    run(758, undefined, c, 60);
    expect(c.getMaxHP()).toBe(68);
    expect(c.getHP()).toBe(68);
  });

  it('sets the current vitality of anything else as well', () => {
    const crate: any = place(new Placeable(new GFFObject()), 'placeables');
    crate.hp = 15;
    crate.setHP(4);
    run(758, undefined, crate, 40);
    expect([crate.getMaxHP(), crate.getHP()]).toEqual([40, 40]);
  });
});

describe('BarkString', () => {
  let bark: any;
  beforeEach(() => {
    bark = jest.fn();
    state.MenuManager = { InGameBark: { barkFromStringRef: bark } };
  });

  it('shows the bark without the speaker saying it to those listening', () => {
    const speaker = creature();
    const said = jest.spyOn(speaker, 'speakString').mockImplementation(() => undefined);
    run(671, speaker, speaker, 42);
    expect(bark.mock.calls[0][0]).toBe(42);
    expect(said).not.toHaveBeenCalled();
  });

  it('does nothing during a conversation', () => {
    state.CutsceneManager = { active: true, dialog: {}, ended: false };
    expect(run(701, undefined)).toBe(1);
    run(671, undefined, undefined, 42);
    expect(bark).not.toHaveBeenCalled();
  });
});

describe('GetFirstEffect / GetNextEffect', () => {
  const withEffects = (count: number): any => {
    const target = creature();
    for(let i = 0; i < count; i++){
      const effect: any = new GameEffectFactory.EffectAssuredDeflection();
      effect.isExposed = true;
      effect.setDurationType(GameEffectDurationType.PERMANENT);
      target.effects.push(effect);
    }
    return target;
  };

  it('carries on in another script, and starts over at the end', () => {
    const target = withEffects(3);
    expect(run(85, undefined, target)).toBe(target.effects[0]);
    expect(run(86, undefined, target)).toBe(target.effects[1]);
    expect(run(86, undefined, target)).toBe(target.effects[2]);
    expect(run(86, undefined, target)).toBeUndefined();
    expect(run(86, undefined, target)).toBe(target.effects[0]);
  });
});

describe('GetFirstInPersistentObject / GetNextInPersistentObject', () => {
  it('lists the living creatures standing in a trigger, west to east, before it has noticed them', () => {
    const zone = trigger();
    const east = creature(4, 0);
    const west = creature(-4, 0);
    creature(0, 0, 0);
    creature(0, 9);
    creature(20, 0);
    expect(zone.objectsInside).toEqual([]);
    expect(residents(zone)).toEqual([west, east]);
  });

  it('includes the party, and leaves out members who are down', () => {
    const zone = trigger();
    const up = creature(1, 0), down = creature(2, 0, 0);
    PartyManager.party = [up, down];
    area.creatures = [];
    expect(residents(zone)).toEqual([up]);
  });

  it('gives only the kind asked for', () => {
    const zone = trigger();
    const walker = creature(-1, 0);
    const crate: any = place(new Placeable(new GFFObject()), 'placeables', 1, 0);
    crate.setHP(5);
    expect(residents(zone)).toEqual([walker]);
    expect(residents(zone, PLACEABLE)).toEqual([crate]);
    expect(residents(zone, ALL)).toEqual(expect.arrayContaining([walker, crate]));
    expect(run(262, undefined, zone, CREATURE, 1)).toBeUndefined();
  });

  it('works for an area of effect', () => {
    const cloud: any = place(new AreaEffect(), 'areaOfEffects', 10, 0);
    cloud.radius = 3;
    const inside = creature(12, 0);
    creature(12.9, 2);
    expect(residents(cloud)).toEqual([inside]);
  });

  it('gives up at the first creature outside an encounter', () => {
    const zone: any = place(new Encounter(new GFFObject()), 'encounters');
    zone.vertices = square(-5, -5, 5, 5);
    zone.buildGeometry();
    const inside = creature(0, 0);
    expect(run(262, undefined, zone, CREATURE, 0)).toBe(inside);
    creature(-4, 9);
    expect(run(262, undefined, zone, CREATURE, 0)).toBeUndefined();
  });
});

it('SetMusicVolume takes 0 to 1', () => {
  const set = jest.spyOn(AudioEngine, 'GAIN_MUSIC', 'set').mockImplementation(() => undefined);
  run(765, undefined, 0.5);
  run(765, undefined, 3);
  run(765, undefined, -1);
  expect(set.mock.calls).toEqual([[0.5], [1], [0]]);
});

describe('SetTrapDisabled', () => {
  const script = () => ({ run: jest.fn(), scriptKey: 1 });

  it('disarms a trapped placeable in the caller\'s name', () => {
    const crate: any = place(new Placeable(new GFFObject()), 'placeables');
    const caller = creature();
    const onDisarm = script();
    crate.scripts[ScriptHook.PlaceableOnDisarm] = onDisarm;
    crate.trapFlag = true;
    crate.setTrapDetectedBy(caller);
    run(555, caller, crate);
    runEvents();
    expect(crate.trapFlag).toBe(false);
    expect(crate.lastDisarmedBy).toBe(caller);
    expect(crate.trapDetectedByIds).toEqual([]);
    expect(onDisarm.run).toHaveBeenCalledTimes(1);
  });

  it('leaves an object without a trap alone', () => {
    const crate: any = place(new Placeable(new GFFObject()), 'placeables');
    const zone = trigger();
    run(555, undefined, crate);
    run(555, undefined, zone);
    run(555, undefined, creature());
    expect(state.module.eventQueue).toHaveLength(0);
  });

  it('disarms a mine, then removes it', () => {
    const mine = trigger();
    mine.type = ModuleTriggerType.TRAP;
    const onDisarm = script();
    mine.scripts[ScriptHook.TriggerOnDisarm] = onDisarm;
    run(555, creature(), mine);
    runEvents();
    expect(onDisarm.run).toHaveBeenCalledTimes(1);
    expect(mine.destroyed).toBeFalsy();
    state.module.timeManager.update(0.01);
    runEvents();
    expect(mine.destroyed).toBe(true);
    expect(onDisarm.run).toHaveBeenCalledTimes(1);
  });
});
