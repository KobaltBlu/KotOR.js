/**
 * How many arguments a compiled script passes to a command, and the TSL
 * commands for conversations, combat state, appearance, effects and healing.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { NWScriptDefK2 } from '@engine/nwscript/NWScriptDefK2';
import { NWScriptStack } from '@engine/nwscript/NWScriptStack';
import { CALL_ACTION, CALL_CPTOPSP } from '@engine/nwscript/nwscriptInstructionSet';
import { ActionWait } from '@engine/actions/ActionWait';
import { GameEventFactory } from '@engine/events/GameEventFactory';
import { GameEffectFactory } from '@engine/effects/GameEffectFactory';
import { Area } from '@engine/module/area/Area';
import { Creature } from '@engine/module/creature/Creature';
import { ModuleTimeManager } from '@engine/module/ModuleTimeManager';
import { AIScheduler } from '@engine/runtime/AIScheduler';
import { GameObjectManager } from '@engine/managers/GameObjectManager';
import { PartyManager } from '@engine/managers/PartyManager';
import { GameState } from '@engine/runtime/GameState';
import { ExcitedDurationRow } from '@engine/combat/combatEngagement';
import { AILevel } from '@core/enums/module/AILevel';
import { GameEffectDurationType } from '@core/enums/effects/GameEffectDurationType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { NWScriptDataType } from '@core/enums/nwscript/NWScriptDataType';
import { StandardFaction } from '@core/enums/nwscript/StandardFaction';
import { GFFObject } from '@core/resource/GFFObject';

const K1 = (NWScriptDefK1 as any).Actions;
const K2 = (NWScriptDefK2 as any).Actions;
const { INTEGER, FLOAT, STRING, OBJECT } = NWScriptDataType;
const state: any = GameState;
const KEYS = ['PartyManager', 'GameObjectManager', 'GameEventFactory', 'GameEffectFactory', 'AppearanceManager', 'TwoDAManager', 'CutsceneManager', 'module', 'GameKey'];
let before: any;
let partyBefore: any;
let area: any;
let nextId = 9100;

beforeEach(() => {
  for(const method of ['error', 'log', 'warn'] as const) jest.spyOn(console, method).mockImplementation(() => undefined);
  before = Object.fromEntries(KEYS.map((key) => [key, state[key]]));
  partyBefore = [PartyManager.party, PartyManager.Player];
  state.PartyManager = PartyManager;
  state.GameObjectManager = GameObjectManager;
  state.GameEventFactory = GameEventFactory;
  state.GameEffectFactory = GameEffectFactory;
  state.TwoDAManager = { datatables: new Map() };
  state.CutsceneManager = { active: false, dialog: undefined, ended: false };
  state.GameKey = GameEngineType.TSL;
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

const creature = (hp = 10, maxHP = hp): any => {
  const c: any = new Creature(new GFFObject());
  c.id = nextId++;
  c.area = area;
  c.hitPoints = maxHP;
  c.currentHitPoints = hp;
  c.getMaxHP = () => maxHP;
  c.weaponPowered = jest.fn();
  c.setAnimationState = jest.fn();
  area.creatures.push(c);
  GameObjectManager.RegisterObject(c);
  return c;
};
const run = (id: number, caller: any, ...args: any[]) =>
  (K2[id].action ?? K1[id].action).call({ caller, getSpellId: () => -1 }, args);

describe('the number of arguments a script passes', () => {
  /** Calls a command with `values` on the stack (first argument last) over one local variable. */
  const call = (definition: any, argCount: number | undefined, values: [any, number][]) => {
    const action = jest.fn();
    const stack = new NWScriptStack();
    const script: any = { stack, caller: creature(), state: [], running: true };
    stack.push(77, INTEGER);
    for(const [value, type] of values.slice().reverse()) stack.push(value, type);
    CALL_ACTION.call(script, { argCount, actionDefinition: { ...definition, type: NWScriptDataType.VOID, action } } as any);
    const left = stack.stack.map((cell) => cell.value);
    return { args: (action.mock.calls[0] as any[])[0] as any[], left, script };
  };

  it('eleven arguments to K1 ActionStartConversation leave the local variable below them alone', () => {
    const them = creature();
    const names: [any, number][] = ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => [name, STRING]);
    const result = call(K1[204], 11, [[them, OBJECT], ['talk', STRING], [0, INTEGER], [0, INTEGER], [1, INTEGER], ...names]);
    expect(result.args).toEqual([them, 'talk', 0, 0, 1, 'a', 'b', 'c', 'd', 'e', 'f', 0]);
    expect(result.left).toEqual([77]);
    CALL_CPTOPSP.call(result.script, { offset: -4, size: 4 } as any);
    expect(result.script.stack.pop().value).toBe(77);
  });

  it('five arguments leave the names to ignore empty', () => {
    const result = call(K1[204], 5, [[undefined, OBJECT], ['', STRING], [0, INTEGER], [0, INTEGER], [0, INTEGER]]);
    expect(result.args.slice(5)).toEqual(['', '', '', '', '', '', 0]);
    expect(result.left).toEqual([77]);
  });

  it('DestroyObject with two and StartNewModule with four take only those', () => {
    const them = creature();
    expect(call(K1[241], 2, [[them, OBJECT], [0.5, FLOAT]])).toMatchObject({ args: [them, 0.5, 0, 0], left: [77] });
    expect(call(K1[509], 4, [['tar_m02ab', STRING], ['wp', STRING], ['', STRING], ['', STRING]]))
      .toMatchObject({ args: ['tar_m02ab', 'wp', '', '', '', '', '', ''], left: [77] });
  });

  it('with no arguments EndGame shows its screen and BeginConversation has no other speaker', () => {
    expect(call(K1[564], 0, [])).toMatchObject({ args: [1], left: [77] });
    expect(call(K1[255], 0, [])).toMatchObject({ args: ['', undefined], left: [77] });
  });

  it('TSL BarkString takes two arguments or four', () => {
    const them = creature();
    expect(call(K2[671], 2, [[them, OBJECT], [1449, INTEGER]])).toMatchObject({ args: [them, 1449, -1, -1], left: [77] });
    expect(call(K2[671], 4, [[them, OBJECT], [1449, INTEGER], [20, INTEGER], [30, INTEGER]]))
      .toMatchObject({ args: [them, 1449, 20, 30], left: [77] });
  });

  it('an object left out with a default of OBJECT_SELF is the caller', () => {
    const result = call({ name: 'x', args: [OBJECT], defaults: [0] }, 0, []);
    expect(result.args).toEqual([result.script.caller]);
  });

  it('takes a required argument even when the count leaves it out', () => {
    // Carth's joining script on Taris passes only the object to AddPartyMember.
    expect(call(K1[574], 1, [[creature(), OBJECT]]).left).toEqual([]);
  });

  it('leaves extra values on the stack, and takes every argument of a full call', () => {
    expect(call(K1[469], 2, [[15, INTEGER], [16, INTEGER]])).toMatchObject({ args: [15], left: [77, 16] });
    expect(call(K1[469], 1, [[15, INTEGER]])).toMatchObject({ args: [15], left: [77] });
    expect(call(K1[469], undefined, [[15, INTEGER]])).toMatchObject({ args: [15], left: [77] });
  });
});

describe('ActionStartConversation in TSL', () => {
  const start = (caller: any, ...args: any[]) => {
    caller.actionDialogObject = jest.fn();
    const full = K2[204].defaults.slice();
    args.forEach((value, i) => { full[i] = value; });
    run(204, caller, ...full);
    return caller.actionDialogObject.mock.calls.length;
  };

  it('gets fallen party members up with 2% of their vitality', () => {
    const leader = creature(30, 100), fallen = creature(0, 200), weak = creature(-3, 20);
    PartyManager.party = [leader, fallen, weak];
    expect(start(creature(), leader)).toBe(1);
    expect([leader, fallen, weak].map((c) => c.getHP())).toEqual([30, 4, 1]);
  });

  it('does not start while the whole party is down', () => {
    const party = [creature(0, 100), creature(-5, 100)];
    PartyManager.party = party;
    expect(start(creature(), party[0])).toBe(0);
    expect(party.map((c) => c.getHP())).toEqual([0, -5]);
  });

  it('raises the caller to the second highest AI level, never lowers it', () => {
    PartyManager.party = [creature()];
    const low = creature(), high = creature();
    state.module.aiScheduler.addObject(low, AILevel.LOW);
    state.module.aiScheduler.addObject(high, AILevel.VERY_HIGH);
    start(low, PartyManager.party[0]);
    start(high, PartyManager.party[0]);
    expect([low.aiLevel, high.aiLevel]).toEqual([AILevel.HIGH, AILevel.VERY_HIGH]);
    low.setCombatState(true);
    low.adjustAILevel();
    expect(low.aiLevel).toBe(AILevel.HIGH);
  });

  it('K1 leaves the fallen where they are', () => {
    const fallen = creature(0, 100), caller = creature();
    PartyManager.party = [creature(), fallen];
    caller.actionDialogObject = jest.fn();
    K1[204].action.call({ caller }, K1[204].defaults.slice());
    expect(caller.actionDialogObject).toHaveBeenCalledTimes(1);
    expect(fallen.getHP()).toBe(0);
  });
});

describe('combat state in TSL', () => {
  it('GetIsInCombat can count only real fights', () => {
    const c = creature();
    expect([run(320, c, c, 0), run(320, c, c, 1)]).toEqual([0, 0]);
    c.setCombatState(true, ExcitedDurationRow.SpellCast);
    expect([run(320, c, c, 0), run(320, c, c, 1)]).toEqual([1, 0]);
    c.setCombatState(true, ExcitedDurationRow.Damage);
    expect([run(320, c, c, 0), run(320, c, c, 1)]).toEqual([1, 1]);
    expect(run(320, c, undefined, 1)).toBe(0);
  });

  it('a fake combat state holds until it is turned off', () => {
    const c = creature();
    run(791, c, c, 1);
    expect(c.weaponPowered).toHaveBeenLastCalledWith(true);
    for(let i = 0; i < 20; i++) c.combatService.updateCombatStateTimer(1);
    expect([c.combatData.combatState, run(320, c, c, 1)]).toEqual([true, 0]);
    run(791, c, c, 0);
    expect(c.combatData.combatState).toBe(false);
    expect(c.weaponPowered).toHaveBeenLastCalledWith(false);
  });

  it('a real fight takes over, runs out by itself, and is not ended by turning the fake one off', () => {
    const c = creature();
    run(791, c, c, 1);
    c.setCombatState(true, ExcitedDurationRow.Damage);
    run(791, c, c, 0);
    expect(c.combatData.combatState).toBe(true);
    run(791, c, c, 1);
    for(let i = 0; i < 9; i++) c.combatService.updateCombatStateTimer(1);
    expect(c.combatData.combatState).toBe(false);
  });

  it('a neutral creature takes no stance', () => {
    const c = creature();
    c.faction = { id: StandardFaction.NEUTRAL };
    run(791, c, c, 1);
    expect(!!c.combatData.combatState).toBe(false);
  });

  it('GetCombatActionsPending is true while the creature has something to do', () => {
    const c = creature();
    expect(run(872, c, c)).toBe(0);
    c.actionQueue.add(new ActionWait());
    expect(run(872, c, c)).toBe(1);
    expect(run(872, c, undefined)).toBe(0);
  });
});

it('the heal target stays with the creature from one script to the next', () => {
  const healer = creature(), other = creature(), hurt = creature();
  run(813, healer, healer, hurt);
  expect(run(814, healer, healer)).toBe(hurt);
  expect(run(814, healer, other)).toBeUndefined();
  run(813, healer, healer, undefined);
  expect(run(814, healer, healer)).toBeUndefined();
});

describe('RemoveEffectByID', () => {
  it('removes the effects whose first value is the number, with what they are linked to', () => {
    const c = creature();
    const effect = (type: string, first: number, id: number) => {
      const e = new (GameEffectFactory as any)[type]();
      e.setInt(0, first);
      e.id = id;
      e.setDurationType(GameEffectDurationType.PERMANENT);
      e.onRemove = jest.fn();
      c.effects.push(e);
      return e;
    };
    effect('EffectVisualEffect', 8000, 51);
    effect('EffectAttackIncrease', 2, 51);
    const other = effect('EffectVisualEffect', 2067, 8000);
    run(867, c, c, 8000);
    for(const event of state.module.eventQueue) event.execute();
    expect(c.effects).toEqual([other]);
  });
});

describe('ChangeObjectAppearance', () => {
  beforeEach(() => {
    state.AppearanceManager = { GetCreatureAppearanceById: (id: number) => id < 700 ? { id, headtrack: 0, head_arc_h: 0, head_arc_v: 0 } : undefined };
  });

  it('loads the new model and keeps the look for good', () => {
    const c = creature();
    c.loadModel = jest.fn(async () => undefined);
    run(850, c, c, 627);
    expect([c.appearance, c.creatureAppearance.id, c.pm_Appearance, c.pm_IsDisguised]).toEqual([627, 627, 627, false]);
    expect(c.loadModel).toHaveBeenCalledTimes(1);
  });

  it('leaves a disguised creature and an unknown appearance alone', () => {
    const c = creature();
    c.loadModel = jest.fn(async () => undefined);
    c.appearance = 5;
    run(850, c, c, 900);
    c.pm_IsDisguised = true;
    run(850, c, c, 627);
    expect(c.appearance).toBe(5);
    expect(c.loadModel).not.toHaveBeenCalled();
  });
});

describe('SetDisableTransit', () => {
  it('belongs to the area and is written to TSL saves only', () => {
    const saved = () => area.getAreaPropertiesStruct();
    run(860, undefined, 1);
    expect(area.disableTransit).toBe(true);
    expect(saved().getFieldByLabel('DisableTransit').getValue()).toBe(1);
    state.GameKey = GameEngineType.KOTOR;
    expect(saved().hasField('DisableTransit')).toBe(false);
  });
});
