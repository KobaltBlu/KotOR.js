/**
 * Demolitions checks on mines: 20 out of combat, a d20 in combat, with their
 * own difficulty and bad-failure margin for disarming, recovering and setting.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    GameKey: 'KOTOR',
    SWRuleSet: { currentDifficulty: 1, traps: [{ setdc: 25 }] },
  },
}));
jest.mock('@core/utility/Dice', () => ({ Dice: { roll: jest.fn() } }));
jest.mock('@engine/actions/minedObject', () => ({ signalTrapTriggered: jest.fn() }));

import { Dice } from '@core/utility/Dice';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameState } from '@engine/runtime/GameState';
import {
  MineSkillResult,
  resolveMineSetCheck,
  resolveMineSkillCheck,
  resolvePassiveMineDetect,
} from '@engine/actions/mineSkill';

const roll = Dice.roll as unknown as jest.Mock;
const state = GameState as any;

const someone = (skill: number, combatState = false): any => ({
  id: 1, combatData: { combatState }, getSkillLevel: () => skill, isPartyMember: () => true,
});
const mine = (dc: number): any => ({ trapDisarmDC: dc, trapDetectDC: dc });

beforeEach(() => {
  state.GameKey = GameEngineType.KOTOR;
  state.SWRuleSet.currentDifficulty = 1;
  roll.mockReset();
  roll.mockReturnValue(1);
});

describe('the roll', () => {
  it('is 20 out of combat for disarming, recovering and setting', () => {
    expect(resolveMineSkillCheck(someone(5), mine(25))).toMatchObject({ result: MineSkillResult.SUCCESS, roll: 20 });
    expect(resolveMineSkillCheck(someone(5), mine(15), { recover: true })).toMatchObject({ result: MineSkillResult.SUCCESS, roll: 20 });
    expect(resolveMineSetCheck(someone(5), 0)).toMatchObject({ result: MineSkillResult.SUCCESS, roll: 20 });
    expect(roll).not.toHaveBeenCalled();
  });

  it('is a d20 in combat', () => {
    roll.mockReturnValue(7);
    expect(resolveMineSkillCheck(someone(5, true), mine(12)).roll).toBe(7);
    expect(resolveMineSetCheck(someone(5, true), 0).roll).toBe(7);
  });

  it('is 20 in combat for a mine set on a door in TSL only', () => {
    expect(resolveMineSetCheck(someone(5, true), 0, true).roll).toBe(1);
    state.GameKey = GameEngineType.TSL;
    expect(resolveMineSetCheck(someone(5, true), 0, true).roll).toBe(20);
    expect(resolveMineSetCheck(someone(5, true), 0, false).roll).toBe(1);
  });
});

describe('failing', () => {
  it('sets the mine off when disarming misses by more than 10', () => {
    expect(resolveMineSkillCheck(someone(0), mine(30)).result).toBe(MineSkillResult.FAIL);
    expect(resolveMineSkillCheck(someone(0), mine(31)).result).toBe(MineSkillResult.FAIL_TRIGGER);
  });

  it('is likelier when recovering: 10 harder, and off when missed by more than 5', () => {
    expect(resolveMineSkillCheck(someone(0), mine(15), { recover: true })).toMatchObject({ result: MineSkillResult.FAIL, dc: 25 });
    expect(resolveMineSkillCheck(someone(0), mine(16), { recover: true })).toMatchObject({ result: MineSkillResult.FAIL_TRIGGER, dc: 26 });
  });

  it('never sets off a mine being set out of combat', () => {
    state.SWRuleSet.traps[1] = { setdc: 125 };
    expect(resolveMineSetCheck(someone(0), 1).result).toBe(MineSkillResult.FAIL);
    expect(resolveMineSetCheck(someone(0, true), 1).result).toBe(MineSkillResult.FAIL_TRIGGER);
  });
});

describe('limits', () => {
  it('no one disarms above 35 in KotOR or 65 in TSL, but recovering has no limit', () => {
    expect(resolveMineSkillCheck(someone(50), mine(36)).result).toBe(MineSkillResult.FAIL);
    expect(resolveMineSkillCheck(someone(50), mine(36), { recover: true }).result).toBe(MineSkillResult.SUCCESS);
    state.GameKey = GameEngineType.TSL;
    expect(resolveMineSkillCheck(someone(50), mine(65)).result).toBe(MineSkillResult.SUCCESS);
    expect(resolveMineSkillCheck(someone(50), mine(66)).result).toBe(MineSkillResult.FAIL);
  });
});

describe('game difficulty', () => {
  it('moves every mine DC by 5 in TSL only', () => {
    state.SWRuleSet.currentDifficulty = 2;
    expect(resolveMineSkillCheck(someone(5), mine(20)).dc).toBe(20);
    state.GameKey = GameEngineType.TSL;
    expect(resolveMineSkillCheck(someone(5), mine(20)).dc).toBe(25);
    expect(resolveMineSetCheck(someone(5), 0).dc).toBe(30);
    expect(resolvePassiveMineDetect(someone(5), mine(20)).dc).toBe(25);
    state.SWRuleSet.currentDifficulty = 0;
    expect(resolveMineSkillCheck(someone(5), mine(20)).dc).toBe(15);
    expect(resolvePassiveMineDetect(someone(5), mine(3)).dc).toBe(1);
  });
});
