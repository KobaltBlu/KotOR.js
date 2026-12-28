/**
 * What characters and objects do with doors and locks, how long animations
 * last, and what the dead do with their orders.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { GFFObject } from '@core/resource/GFFObject';
import { ActionParameterType } from '@core/enums/actions/ActionParameterType';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { ActionType } from '@core/enums/actions/ActionType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { CombatActionType } from '@core/enums/combat/CombatActionType';
import { ModuleDoorOpenState } from '@core/enums/module/ModuleDoorOpenState';
import { ActionFactory } from '@engine/actions/ActionFactory';
import { orderSwitchWeapons } from '@engine/actions/orderSwitchWeapons';
import * as useRange from '@engine/actions/useRange';
import * as minedObject from '@engine/actions/minedObject';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { PartyManager } from '@engine/managers/PartyManager';
import { Creature } from '@engine/module/creature/Creature';
import { Door } from '@engine/module/door/Door';
import { Placeable } from '@engine/module/Placeable';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { EngineModeController } from '@engine/runtime/EngineModeController';
import { GameState } from '@engine/runtime/GameState';

const K1 = (NWScriptDefK1 as any).Actions;
const state: any = GameState;
const KEYS = ['PartyManager', 'InventoryManager', 'ActionFactory', 'GUITimingBarManager', 'FeedbackMessageManager', 'GameObjectManager', 'MenuManager', 'TwoDAManager', 'guiAudioEmitter', 'GameKey', 'Mode', 'module'];
let before: any;
let partyBefore: any;
let inRange = true;
let nextId = 9900;
const sound = jest.fn();
const objects = new Map<number, unknown>();

beforeEach(() => {
  for(const method of ['error', 'log', 'warn'] as const) jest.spyOn(console, method).mockImplementation(() => undefined);
  jest.spyOn(useRange, 'isInUseRange').mockImplementation(() => inRange);
  before = Object.fromEntries(KEYS.map((key) => [key, state[key]]));
  partyBefore = [PartyManager.party, PartyManager.Player];
  sound.mockClear();
  inRange = true;
  Object.assign(state, {
    PartyManager, ActionFactory,
    GameObjectManager: { GetClientObjectById: (id: number) => objects.get(id), GetObjectById: (id: number) => objects.get(id) },
    InventoryManager: { inventory: [] },
    GUITimingBarManager: { startMs: jest.fn(), stopFor: jest.fn() },
    FeedbackMessageManager: { SendFeedbackMessage: jest.fn(), BroadcastSkillData: jest.fn(), AddMessage: jest.fn() },
    TwoDAManager: { datatables: new Map() },
    guiAudioEmitter: { playSoundFireAndForget: sound },
    GameKey: GameEngineType.KOTOR,
    Mode: EngineMode.INGAME,
  });
  PartyManager.party = [];
});
afterEach(() => {
  jest.restoreAllMocks();
  for(const key of KEYS) state[key] = before[key];
  [PartyManager.party, PartyManager.Player] = partyBefore;
});

const creature = (): any => {
  const c: any = new Creature(new GFFObject());
  c.id = nextId++;
  c.hitPoints = c.currentHitPoints = 50;
  c.getMaxHP = () => 50;
  c.setAnimationState = jest.fn();
  objects.set(c.id, c);
  return c;
};
const object = (o: any): any => {
  Object.assign(o, { id: nextId++, isDead: () => false });
  objects.set(o.id, o);
  return o;
};
const door = (): any => {
  const d = object(new Door(new GFFObject()));
  d.openDoor = jest.fn(() => { d.openState = ModuleDoorOpenState.OPEN1; });
  d.closeDoor = jest.fn();
  return d;
};
const order = (Kind: any, owner: any, ...params: any[]): any => {
  const action = new Kind();
  params.forEach((value, i) => action.setParameter(i, i === 0 && typeof value === 'object' ? ActionParameterType.DWORD : ActionParameterType.INT, value));
  owner.actionQueue.add(action);
  return action;
};
const queued = (o: any) => Array.from(o.actionQueue as any[], (action) => action.type);

describe('opening and closing', () => {
  it('gives the door half a second before the next order', () => {
    for(const owner of [creature(), door()]){
      const d = door();
      expect(order(ActionFactory.ActionOpenDoor, owner, d, 0).update(0)).toBe(ActionStatus.COMPLETE);
      expect(d.openDoor).toHaveBeenCalledWith(owner);
      expect(queued(owner)[0]).toBe(ActionType.ActionWait);
      expect(owner.actionQueue[0].getParameter(0)).toBe(0.5);
    }
  });

  it('counts a door that is already open as opened', () => {
    const d = door(), c = creature();
    d.openState = ModuleDoorOpenState.OPEN1;
    expect(order(ActionFactory.ActionOpenDoor, c, d, 0).update(0)).toBe(ActionStatus.COMPLETE);
    expect(d.openDoor).not.toHaveBeenCalled();
  });

  it('walks to a door it closes, and closes containers too', () => {
    const c = creature(), box = object(new Placeable(new GFFObject()));
    box.isOpen = () => true;
    box.close = jest.fn();
    const move = jest.spyOn(useRange, 'queueMoveIntoUseRange').mockReturnValueOnce(true).mockReturnValue(false);
    K1[44].action.call({ caller: c }, [box]);
    c.actionQueue[0].update(0);
    expect(move.mock.calls[0][3]).toEqual({ run: false });
    c.actionQueue[0].update(0);
    expect(box.close).toHaveBeenCalledWith(c);
  });
});

describe('locking', () => {
  const locksmith = (): any => {
    const c = creature();
    c.getSkillLevel = () => 0;
    return c;
  };
  const lock = (owner: any, target: any) => {
    const action = order(ActionFactory.ActionLockObject, owner, target);
    let status = action.update(0);
    if(status === ActionStatus.IN_PROGRESS) status = action.update(0);
    return status;
  };

  it('works on the lock before anything is settled', () => {
    const c = locksmith(), d = door();
    d.locked = true;
    const action = order(ActionFactory.ActionLockObject, c, d);
    expect(action.update(0)).toBe(ActionStatus.IN_PROGRESS);
    expect(queued(c)[0]).toBe(ActionType.ActionPlayAnimation);
    expect(action.update(0)).toBe(ActionStatus.COMPLETE);
  });

  it('turns a key without running the lock script', () => {
    const c = locksmith(), d = door();
    Object.assign(d, { keyName: 'k', keyRequired: true, lock: jest.fn() });
    c.inventory = [{ getTag: () => 'k' }];
    expect(lock(c, d)).toBe(ActionStatus.COMPLETE);
    expect([d.locked, d.lock.mock.calls.length]).toEqual([true, 0]);
  });

  it('lets a door lock itself and nothing else', () => {
    const d = door(), other = door();
    expect(lock(d, d)).toBe(ActionStatus.COMPLETE);
    expect(lock(d, other)).toBe(ActionStatus.FAILED);
    expect([!!d.locked, !!other.locked]).toEqual([true, false]);
  });
});

describe('playing an animation', () => {
  const play = (c: any, row: any, length: number, ...params: any[]) => {
    c.animationConstantToAnimation = () => row;
    c.getAnimationLength = () => length;
    c.applyAnimationByMode = jest.fn();
    return order(ActionFactory.ActionPlayAnimation, c, ...params);
  };

  it('plays a one-shot through once, whatever time is asked for', () => {
    const action = play(creature(), { fireforget: '1' }, 2, 10100, 1, 9);
    expect(action.update(1.9)).toBe(ActionStatus.IN_PROGRESS);
    expect(action.update(0.1)).toBe(ActionStatus.COMPLETE);
  });

  it('holds a loop for the time asked for, and a second when nothing is known', () => {
    const loop = play(creature(), { looping: '1' }, 2, 10100, 1, 9);
    expect([loop.update(8.9), loop.update(0.2)]).toEqual([ActionStatus.IN_PROGRESS, ActionStatus.COMPLETE]);
    const unknown = play(creature(), undefined, 0, 10100, 1, 0);
    expect([unknown.update(0.9), unknown.update(0.2)]).toEqual([ActionStatus.IN_PROGRESS, ActionStatus.COMPLETE]);
  });

  it('swallows the same long pose queued again behind it', () => {
    const c = creature();
    const first = play(c, { looping: '1' }, 2, 10100, 1, 30);
    play(c, { looping: '1' }, 2, 10100, 1, 30);
    const other = play(c, { looping: '1' }, 2, 10101, 1, 30);
    first.update(0);
    expect(Array.from(c.actionQueue)).toEqual([first, other]);
  });

  it('is heard working on a mine only as the player, once', () => {
    const player = creature(), friend = creature();
    PartyManager.party = [player, friend];
    for(const c of [friend, player]){
      const action = play(c, undefined, 0, 0x2794, 1, 4.5, 1);
      action.update(0.5);
      expect(sound).not.toHaveBeenCalled();
      action.update(0.5);
      action.update(0.5);
    }
    expect(sound.mock.calls).toEqual([['gui_minedisarm']]);
  });
});

describe('orders of the dead', () => {
  it('come to nothing', () => {
    const c = creature(), d = door();
    c.isDead = () => true;
    const script = { setCaller: jest.fn(), seekTo: jest.fn(), runScript: jest.fn() };
    for(const action of [
      order(ActionFactory.ActionDoCommand, c, script), order(ActionFactory.ActionWait, c, 5),
      order(ActionFactory.ActionPlayAnimation, c, 10100, 1, 0), order(ActionFactory.ActionOpenDoor, c, d),
      order(ActionFactory.ActionCloseDoor, c, d), order(ActionFactory.ActionLockObject, c, d),
      order(ActionFactory.ActionPauseDialog, c), order(ActionFactory.ActionResumeDialog, c),
    ]) expect(action.update(0)).toBe(ActionStatus.FAILED);
    expect(script.runScript).not.toHaveBeenCalled();
  });
});

describe('a bark', () => {
  it('is shown and not heard', () => {
    const c = creature(), barkFromStringRef = jest.fn();
    state.MenuManager = { InGameBark: { barkFromStringRef } };
    c.speakString = jest.fn();
    order(ActionFactory.ActionBarkString, c, 42).update(0);
    expect(barkFromStringRef).toHaveBeenCalledTimes(1);
    expect(c.speakString).not.toHaveBeenCalled();
  });
});

describe('free look', () => {
  it('ends when the leader gets something to do', () => {
    const leader = creature();
    leader.isReady = true;
    PartyManager.party = [leader];
    state.Mode = EngineMode.FREELOOK;
    const change = jest.spyOn(EngineModeController, 'SetEngineMode').mockImplementation(() => undefined);
    leader.aiUpdate(0.01);
    expect(change).not.toHaveBeenCalled();
    order(ActionFactory.ActionWait, leader, 1);
    leader.aiUpdate(0.01);
    expect(change).toHaveBeenCalledWith(EngineMode.INGAME);
  });

  it('leaves everybody else to get on with their orders', () => {
    const other = creature();
    other.isReady = true;
    PartyManager.party = [creature()];
    state.Mode = EngineMode.FREELOOK;
    state.module = { readyToProcessEvents: true };
    order(ActionFactory.ActionWait, other, 2);
    other.aiUpdate(0.6);
    expect(other.actionQueue.length).toBe(1);
    other.aiUpdate(0.6);
    expect(other.actionQueue.length).toBe(0);
    expect(state.Mode).toBe(EngineMode.FREELOOK);
  });
});

describe('cutting through a door (TSL)', () => {
  const cut = (d: any) => {
    const c = creature();
    c.setCombatState = jest.fn();
    return { c, status: order(ActionFactory.ActionDoorSaber, c, d, 1, 1).update(0) };
  };

  it('runs the unlock script and opens it', () => {
    const d = door();
    d.locked = true;
    d.unlock = jest.fn(() => { d.locked = false; });
    const { c, status } = cut(d);
    expect(status).toBe(ActionStatus.COMPLETE);
    expect(d.unlock).toHaveBeenCalledWith(c);
    expect(d.openDoor).toHaveBeenCalledWith(c);
    expect(c.setCombatState).toHaveBeenCalled();
  });

  it('sets off a mine on it instead', () => {
    jest.spyOn(minedObject, 'setOffMineByUse').mockReturnValue(true);
    const d = door();
    d.locked = true;
    expect(cut(d).status).toBe(ActionStatus.FAILED);
    expect(d.openDoor).not.toHaveBeenCalled();
  });
});

describe('switching weapons (TSL)', () => {
  it('replaces other orders out of combat and lines up in combat', () => {
    const calm = creature(), fighter = creature();
    order(ActionFactory.ActionWait, calm, 1);
    orderSwitchWeapons(calm);
    expect(queued(calm)).toEqual([ActionType.ActionSwitchWeapons]);
    fighter.combatData.combatState = true;
    orderSwitchWeapons(fighter);
    expect(queued(fighter)).toEqual([ActionType.ActionCombat]);
    expect(fighter.combatRound.scheduledActionList.map((a: any) => a.actionType)).toEqual([CombatActionType.SWITCH_WEAPONS]);
  });

  it('takes no time from the round, and a second press has to wait a second', () => {
    const fighter = creature();
    fighter.combatData.combatState = true;
    orderSwitchWeapons(fighter);
    orderSwitchWeapons(fighter);
    expect(fighter.combatRound.scheduledActionList).toHaveLength(1);
    fighter.actionQueue[0].update(0);
    expect(queued(fighter)[0]).toBe(ActionType.ActionSwitchWeapons);
    expect(fighter.combatRound.roundPaused).toBe(false);

    fighter.updateExcitedDuration(1);
    orderSwitchWeapons(fighter);
    expect(fighter.combatRound.scheduledActionList).toHaveLength(1);
  });

  it('puts a pistol away with its sound when the other set is empty', () => {
    const player = creature(), pistol: any = { baseItem: { itemType: 1, invSoundType: 6 }, setPowered: jest.fn() };
    PartyManager.party = [player];
    state.TwoDAManager.datatables.set('inventorysnds', { rows: { 6: { inventorysound: 'it_pistol' } } });
    player.unequipSlot = jest.fn();
    player.equipItem = jest.fn();
    const sets: any = { 0x10: pistol };
    player.GetItemInSlot = (slot: number) => sets[slot];
    order(ActionFactory.ActionSwitchWeapons, player).update(0);
    sets[0x40000] = {};
    order(ActionFactory.ActionSwitchWeapons, player).update(0);
    expect(sound.mock.calls).toEqual([['it_pistol']]);
  });
});

describe('ClearAllActions', () => {
  it('works for doors and placeables as well', () => {
    const d = door();
    order(ActionFactory.ActionWait, d, 1);
    K1[9].action.call({ caller: d }, []);
    expect(queued(d)).toEqual([]);
  });
});
