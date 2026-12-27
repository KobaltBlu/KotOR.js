/**
 * What entering a mine or an exit does.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));
jest.mock('@engine/module/moduleTransition', () => ({ enterModuleTransition: jest.fn() }));

import { setOffGroundMine } from '@engine/actions/mineSkill';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { ModuleTriggerType } from '@core/enums/module/ModuleTriggerType';
import { ScriptHook } from '@core/enums/module/ScriptHook';
import { NWScriptEventType } from '@core/enums/nwscript/NWScriptEventType';
import { GFFObject } from '@core/resource/GFFObject';
import { EventDestroyObject } from '@engine/events/EventDestroyObject';
import { EventSignalEvent } from '@engine/events/EventSignalEvent';
import { FeedbackMessageManager } from '@engine/managers/FeedbackMessageManager';
import { enterModuleTransition } from '@engine/module/moduleTransition';
import { Trigger } from '@engine/module/Trigger';
import { setDefaultRuntimeContext } from '@engine/runtime/context/defaultRuntimeContext';
import { GameState } from '@engine/runtime/GameState';

const state = GameState as any;
let ran: string[], leader: any, events: any[];

function trigger(type: ModuleTriggerType, over: any = {}): any {
  const t: any = new Trigger(new GFFObject());
  Object.assign(t, { type, detonate: jest.fn(), setWillDestroy: jest.fn() }, over);
  for(const [hook, name] of [[ScriptHook.TriggerOnTrapTriggered, 'trap'], [ScriptHook.TriggerOnEnter, 'enter'], [ScriptHook.TriggerOnDisarm, 'disarm']] as const){
    t.scripts[hook] = { scriptKey: hook, run: () => { ran.push(name); } };
  }
  return t;
}

beforeEach(() => {
  ran = [];
  events = [];
  leader = { objectType: GameObjectType.GameObject | GameObjectType.Creature, isHostile: () => true };
  state.PartyManager = { party: [leader] };
  state.InventoryManager = { inventory: [] as any[], removeItem: jest.fn() };
  jest.spyOn(FeedbackMessageManager, 'SendFeedbackMessage').mockImplementation(() => {});
  setDefaultRuntimeContext({
    createSignalEvent: () => new EventSignalEvent(), addEvent: (event: any) => events.push(event),
    getPauseDay: () => 0, getPauseTime: () => 0, getMode: () => 0, getCurrentPlayer: () => leader,
  } as any);
  (enterModuleTransition as jest.Mock).mockClear();
});

describe('a mine on the ground', () => {
  it('runs its trap script, then its enter script, and is gone', () => {
    const mine = trigger(ModuleTriggerType.TRAP, { trapOneShot: true });
    setOffGroundMine(mine, leader);
    expect(ran).toEqual(['trap', 'enter']);
    expect(mine.detonate).toHaveBeenCalled();
  });

  it('can go off again when it is not one-shot', () => {
    const mine = trigger(ModuleTriggerType.TRAP, { trapOneShot: false, trapTriggered: true });
    setOffGroundMine(mine, leader);
    expect([mine.detonate.mock.calls.length, mine.trapTriggered]).toEqual([0, false]);
  });

  it('is disarmed by its key, which can be used up', () => {
    const key = { getTag: () => 'Mine_Key', getStackSize: () => 2 };
    state.InventoryManager.inventory = [key];
    const mine = trigger(ModuleTriggerType.TRAP, { keyName: 'mine_key', autoRemoveKey: 1 });
    setOffGroundMine(mine, leader);
    expect(ran).toEqual(['disarm']);
    expect(mine.setWillDestroy).toHaveBeenCalledWith(true);
    expect(mine.lastDisarmedBy).toBe(leader);
    expect(state.InventoryManager.removeItem).toHaveBeenCalledWith(key);
  });

  it('does nothing to somebody it is no threat to', () => {
    leader.isHostile = () => false;
    trigger(ModuleTriggerType.TRAP).onEnter(leader);
    expect(events).toEqual([]);
  });

  it('stays while a script keeps it from being destroyed', () => {
    const mine = trigger(ModuleTriggerType.TRAP, { isDestroyable: false, destroy: jest.fn() });
    const event: any = new EventDestroyObject();
    event.getObject = () => mine;
    event.execute();
    expect(mine.destroy).not.toHaveBeenCalled();
    mine.isDestroyable = true;
    event.execute();
    expect(mine.destroy).toHaveBeenCalled();
  });
});

describe('exits', () => {
  it('only an exit changes module, and it never runs an enter script', () => {
    trigger(ModuleTriggerType.TRANSITION, { linkedToModule: 'danm14aa' }).onEnter(leader);
    expect(enterModuleTransition).toHaveBeenCalledTimes(1);
    trigger(ModuleTriggerType.TRANSITION).onEnter(leader);
    expect(events).toEqual([]);
    trigger(ModuleTriggerType.GENERIC, { linkedToModule: 'danm14aa' }).onEnter(leader);
    expect(enterModuleTransition).toHaveBeenCalledTimes(1);
    expect(events).toHaveLength(1);
  });
});

it.each([[GameEngineType.KOTOR, 'sender'], [GameEngineType.TSL, 'trigger']])('runs a user-defined script as the right object in game %s', (game, who) => {
  state.GameKey = game;
  state.module = undefined;
  const target = trigger(ModuleTriggerType.GENERIC), run = jest.fn();
  target.scripts[ScriptHook.TriggerOnUserDefined] = { scriptKey: ScriptHook.TriggerOnUserDefined, run };
  const { NWScriptEvent } = jest.requireActual('@engine/nwscript/events') as any;
  const user = new NWScriptEvent();
  user.type = NWScriptEventType.EventUserDefined;
  user.setIntList([50]);
  const event: any = new EventSignalEvent();
  event.event = user;
  event.getCaller = () => leader;
  event.getObject = () => target;
  event.execute();
  expect(run.mock.calls[0][0]).toBe(who === 'sender' ? leader : target);
  expect(target.userDefinedEventNumber).toBe(50);
});
