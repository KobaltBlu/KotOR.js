/**
 * Picking a lock: 20 out of combat or a d20 in combat, plus Security and the
 * tool, against the lock's DC (K1's own number, TSL's preset and difficulty).
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/module/guards/isDoor', () => ({ isDoor: (o: any) => o?.kind === 'door' }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { SSFType } from '@core/enums/resource/SSFType';
import { ModuleItemProperty } from '@core/enums/module/ModuleItemProperty';
import { Dice } from '@core/utility/Dice';
import { GameState } from '@engine/runtime/GameState';
import { SkillCheckResult } from '@engine/enums/engine/SkillCheck';
import { getOpenLockDC, pickLock, queueUnlockThenOpen, rememberPlayerLevel, reportLockCheck } from '@engine/actions/lockPicking';

const state = GameState as any;
const player = { getTotalClassLevel: () => 11 };

function thief(rank: number, over: any = {}): any {
  return {
    combatData: { combatState: false }, isPC: 1,
    getSkillRank: () => rank, playSoundSet: jest.fn(), removeItem: jest.fn(), ...over,
  };
}
function locked(kind: 'door' | 'box', over: any = {}): any {
  return { kind, openLockDC: 28, unlock: jest.fn(), openDoor: jest.fn(), use: jest.fn(), isDead: () => false, ...over };
}
function spike(bonus: number, charges = 0): any {
  return {
    charges,
    properties: [{ is: (t: number) => t === ModuleItemProperty.ThievesTools, isUseable: () => true, costValue: bonus }],
  };
}

beforeEach(() => {
  jest.restoreAllMocks();
  Object.assign(state, {
    GameKey: GameEngineType.KOTOR,
    infiniteUses: false,
    SWRuleSet: { currentDifficulty: 1 },
    GlobalVariableManager: { GetGlobalNumber: () => 13 },
    FeedbackMessageManager: { BroadcastSkillData: jest.fn() },
    PartyManager: { party: [], Player: player, GiveXP: jest.fn() },
  });
});

describe('pickLock', () => {
  it('needs 20 + rank to reach the DC out of combat', () => {
    const door = locked('door');
    expect(pickLock(thief(7), door)).toBe(false);
    expect(door.unlock).not.toHaveBeenCalled();
    expect(door.openDoor).not.toHaveBeenCalled();
    expect(pickLock(thief(8), door)).toBe(true);
    expect(door.openDoor).toHaveBeenCalledTimes(1);
  });

  it('rolls a d20 in combat', () => {
    const roll = jest.spyOn(Dice, 'roll');
    const inCombat = thief(8, { combatData: { combatState: true } });
    roll.mockReturnValue(19);
    expect(pickLock(inCombat, locked('door'))).toBe(false);
    roll.mockReturnValue(20);
    expect(pickLock(inCombat, locked('door'))).toBe(true);
  });

  it('a failed try does not touch the container', () => {
    const box = locked('box');
    const picker = thief(0);
    pickLock(picker, box);
    expect(box.use).not.toHaveBeenCalled();
    expect(picker.playSoundSet).toHaveBeenCalledWith(SSFType.UNLOCK_FAIL);
  });

  it('a container opens for the player or the leader, and only unlocks for others', () => {
    const companion = thief(10, { isPC: 0 });
    const box = locked('box');
    pickLock(companion, box);
    expect(box.unlock).toHaveBeenCalled();
    expect(box.use).not.toHaveBeenCalled();
    state.PartyManager.party = [companion];
    pickLock(companion, box);
    expect(box.use).toHaveBeenCalledTimes(1);
  });

  it('a tool adds its bonus to this try and is used up either way', () => {
    const picker = thief(3);
    const tool = spike(5);
    expect(pickLock(picker, locked('door'), tool)).toBe(true);
    expect(picker.removeItem).toHaveBeenCalledWith(tool, 1);
    const charged = spike(1, 3);
    expect(pickLock(picker, locked('door'), charged)).toBe(false);
    expect(charged.charges).toBe(2);
    expect(picker.removeItem).toHaveBeenCalledTimes(1);
  });
});

describe('TSL locks', () => {
  beforeEach(() => { state.GameKey = GameEngineType.TSL; });

  it('presets ignore the stored number and follow the difficulty', () => {
    const door = locked('door', { openLockDC: 7, openLockDiff: 1, openLockDiffMod: 0 });
    expect(getOpenLockDC(door)).toBe(21);
    state.SWRuleSet.currentDifficulty = 2;
    expect(getOpenLockDC(door)).toBe(26);
    state.SWRuleSet.currentDifficulty = 0;
    expect(getOpenLockDC(door)).toBe(16);
    state.GameKey = GameEngineType.KOTOR;
    expect(getOpenLockDC(door)).toBe(7);
  });

  it('the hardest preset keeps the level the player had when first seen', () => {
    const door = locked('door', { openLockDiff: 3, openLockDiffMod: -2, pcLevelAtSpawn: 0 });
    rememberPlayerLevel(door);
    expect(getOpenLockDC(door)).toBe(21 + 13 + 7 - 2);
    state.GlobalVariableManager.GetGlobalNumber = () => 20;
    rememberPlayerLevel(door);
    expect(door.pcLevelAtSpawn).toBe(13);
  });

  it('pays the party 5 a level, 10 for a lock at level + 20 or more', () => {
    const picker = thief(20);
    state.PartyManager.party = [picker];
    const custom = (dc: number) => locked('door', { openLockDiff: 4, openLockDC: dc });
    pickLock(picker, custom(30));
    pickLock(picker, custom(31));
    expect(state.PartyManager.GiveXP.mock.calls.map((c: any[]) => c[0])).toEqual([55, 110]);
  });

  it('pays nothing to outsiders, on a failure, or in K1', () => {
    const picker = thief(20);
    pickLock(picker, locked('door', { openLockDiff: 4 }));
    state.PartyManager.party = [picker];
    pickLock(picker, locked('door', { openLockDiff: 4, openLockDC: 60 }));
    state.GameKey = GameEngineType.KOTOR;
    pickLock(picker, locked('door'));
    expect(state.PartyManager.GiveXP).not.toHaveBeenCalled();
  });
});

describe('queueUnlockThenOpen', () => {
  it('goes in front of the queue: unlock first, then open', () => {
    const make = (name: string) => class { name = name; setParameter() {} };
    state.ActionFactory = {
      ActionOpenDoor: make('open'), ActionUseObject: make('use'), ActionUnlockObject: make('unlock'),
    };
    const queue: any[] = [{ name: 'walk' }];
    const caller: any = { actionQueue: { addFront: (a: any) => queue.unshift(a) } };
    queueUnlockThenOpen(caller, locked('box'));
    expect(queue.map((a) => a.name)).toEqual(['unlock', 'use', 'walk']);
    queueUnlockThenOpen(caller, locked('door'));
    expect(queue.slice(0, 2).map((a) => a.name)).toEqual(['unlock', 'open']);
  });
});

describe('what the player is told about a try', () => {
  const told = () => state.FeedbackMessageManager.BroadcastSkillData.mock.calls.map(([d]: any[]) => [d.creature, d.target, d.result]);

  it('names the picker and the lock, and how it went', () => {
    const picker = thief(8);
    const door = locked('door');
    pickLock(picker, door);
    const vault = locked('door', { openLockDC: 100 });
    pickLock(picker, vault);
    const weak = thief(7);
    pickLock(weak, door);
    expect(told()).toEqual([
      [picker, door, SkillCheckResult.SUCCESS],
      [picker, vault, SkillCheckResult.IMPOSSIBLE],
      [weak, door, SkillCheckResult.SKILL_TOO_LOW],
    ]);
  });

  it('a roll missed in combat is only a failure', () => {
    jest.spyOn(Dice, 'roll').mockReturnValue(1);
    const picker = thief(8, { combatData: { combatState: true } });
    const door = locked('door');
    pickLock(picker, door);
    expect(told()).toEqual([[picker, door, SkillCheckResult.FAILURE]]);
  });

  it('a lock that takes a key cannot be picked at all', () => {
    const picker = thief(80);
    const door = locked('door');
    reportLockCheck(picker, { roll: 0, rank: 0, dc: 0 }, door);
    expect(told()).toEqual([[picker, door, SkillCheckResult.IMPOSSIBLE]]);
  });
});
