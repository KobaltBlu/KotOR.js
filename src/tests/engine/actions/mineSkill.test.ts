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
import { SkillCheckName, SkillCheckResult } from '@engine/enums/engine/SkillCheck';
import {
  MineSkillResult,
  reportMineCheck,
  resolveMineSetCheck,
  resolveMineSkillCheck,
  resolvePassiveMineDetect,
} from '@engine/actions/mineSkill';

const roll = Dice.roll as unknown as jest.Mock;
const state = GameState as any;

const someone = (skill: number, combatState = false, ranks = 0): any => ({
  id: 1, combatData: { combatState }, getSkillLevel: () => skill, getSkillRank: () => ranks, isPartyMember: () => true,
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

describe('setting a mine in K1', () => {
  it('is 2 better with more than 4 ranks of its own, whatever adds to the skill', () => {
    expect(resolveMineSetCheck(someone(9, false, 4), 0).skill).toBe(9);
    expect(resolveMineSetCheck(someone(5, false, 5), 0).skill).toBe(7);
    state.GameKey = GameEngineType.TSL;
    expect(resolveMineSetCheck(someone(5, false, 5), 0).skill).toBe(5);
  });
});

describe('flagging and examining', () => {
  it('can succeed on a mine too hard for anyone to disarm', () => {
    expect(resolveMineSkillCheck(someone(20), mine(40)).result).not.toBe(MineSkillResult.SUCCESS);
    expect(resolveMineSkillCheck(someone(20), mine(40), { flag: true })).toMatchObject({ result: MineSkillResult.SUCCESS, dc: 35 });
    expect(resolveMineSkillCheck(someone(20), mine(40), { examine: true })).toMatchObject({ result: MineSkillResult.SUCCESS, dc: 33 });
  });

  it('do not take a mine of the party for the creature\'s own', () => {
    const planted = { ...mine(60), setByPlayerParty: true };
    expect(resolveMineSkillCheck(someone(5), planted).result).toBe(MineSkillResult.OWNED);
    expect(resolveMineSkillCheck(someone(5), planted, { flag: true }).result).not.toBe(MineSkillResult.OWNED);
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

describe('what the player is told', () => {
  const told = (owner: any, skill: SkillCheckName, check: any, target?: any) => {
    const BroadcastSkillData = jest.fn();
    state.FeedbackMessageManager = { BroadcastSkillData };
    reportMineCheck(owner, skill, check, target);
    return (BroadcastSkillData.mock.calls[0] as any[])[0];
  };

  it('a failure out of combat means the skill is too low', () => {
    const target = mine(30);
    const check = resolveMineSkillCheck(someone(5), target);
    expect(told(someone(5), SkillCheckName.DISABLE_MINE, check, target)).toMatchObject({
      target, roll: 20, rank: 5, dc: 30, rankName: SkillCheckName.DEMOLITIONS, result: SkillCheckResult.SKILL_TOO_LOW,
    });
  });

  it('in combat a near miss is a failure and a wide one sets the mine off', () => {
    const fighter = someone(5, true);
    const near = resolveMineSkillCheck(fighter, mine(16));
    expect(told(fighter, SkillCheckName.DISABLE_MINE, near, mine(16)).result).toBe(SkillCheckResult.FAILURE);
    const wide = resolveMineSkillCheck(fighter, mine(17));
    expect(told(fighter, SkillCheckName.DISABLE_MINE, wide, mine(17)).result).toBe(SkillCheckResult.SET_OFF);
  });

  it('the own mine needs no check', () => {
    const own = { ...mine(30), setByPlayerParty: true };
    const check = resolveMineSkillCheck(someone(0), own);
    expect(told(someone(0), SkillCheckName.RECOVER_MINE, check, own).result).toBe(SkillCheckResult.OWN_MINE);
  });

  it('TSL takes 20 when mining a door even in combat, so failing means the skill is too low', () => {
    state.GameKey = GameEngineType.TSL;
    const fighter = someone(1, true);
    const check = resolveMineSetCheck(fighter, 0, true);
    expect(told(fighter, SkillCheckName.SET_MINE, check, {}).result).toBe(SkillCheckResult.SKILL_TOO_LOW);
  });
});
