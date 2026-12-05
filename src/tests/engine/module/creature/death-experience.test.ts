/**
 * Kill experience: hostile creatures outside the party award the party
 * xptable[player level - 1][challenge rating] scaled by npc.2da PercentXP.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const createOnObject = jest.fn();
jest.mock('@engine/render/TextSprite3D', () => ({
  TextSprite3D: { CreateOnObject: (...args: unknown[]) => createOnObject(...args) },
}));

const giveXP = jest.fn();
const state: any = {
  GameKey: 'KOTOR',
  PartyManager: { Player: undefined, party: [], GiveXP: (...args: unknown[]) => giveXP(...args) },
  FactionManager: { factions: new Map() },
  TwoDAManager: { datatables: new Map() },
  SWRuleSet: { expTable: { expList: [0, 1000, 3000, 6000, 10000, 15000] } },
  FeedbackMessageManager: { GetFeedbackTypeEnabled: () => true },
  TLKManager: { GetStringById: (id: number) => (id === 0x9697 ? { Value: 'XP' } : undefined) },
};
jest.mock('@engine/runtime/GameState', () => ({ GameState: state }));

import {
  K1_DEATH_EXPERIENCE,
  TSL_DEATH_EXPERIENCE,
  applyDeathExperience,
  calculateDeathExperience,
  deathExperienceAward,
  deathExperienceChallengeRating,
  playerLevelForExperience,
  xpTableValue,
} from '@engine/module/creature/death-experience';
import { GameEngineType } from '@core/enums/engine/GameEngineType';

/** K1 xptable rows for levels 1 and 2 (column 0 is the level label). */
const k1XpTable = {
  columns: ['__rowlabel', 'level', 'c0', 'c1', 'c2', 'c3'],
  rows: {
    0: { level: '1', c0: '50', c1: '100', c2: '200', c3: '300' },
    1: { level: '2', c0: '25', c1: '75', c2: '150', c3: '250' },
  },
};

const k1Npc = {
  columns: ['__rowlabel', 'label', 'percentxp'],
  rows: {
    9: { label: 'GAME_XP_General', percentxp: '100' },
    10: { label: 'PER_NPC_Bonus', percentxp: '0' },
  },
};

function faction(id: number, repToPlayer: number){
  return { id, reputations: [{ reputation: repToPlayer }] };
}

describe('kill experience rules', () => {
  it('finds the player level from exptable', () => {
    const exp = [0, 1000, 3000, 6000];
    expect(playerLevelForExperience(0, exp, 20)).toBe(1);
    expect(playerLevelForExperience(2725, exp, 20)).toBe(2);
    expect(playerLevelForExperience(3000, exp, 20)).toBe(3);
  });

  it('reads xptable by data column, the level label being column 0', () => {
    expect(xpTableValue(k1XpTable, 1, 0)).toBe(2);
    expect(xpTableValue(k1XpTable, 1, 3 + 1)).toBe(250);
    expect(xpTableValue(k1XpTable, 1, 99)).toBe(0);
  });

  it('gives a level 2 player 250 for a CR 3 kill and 75 for CR 1', () => {
    expect(calculateDeathExperience(2, 3, K1_DEATH_EXPERIENCE, k1XpTable, 100)).toBe(250);
    expect(calculateDeathExperience(2, 1, K1_DEATH_EXPERIENCE, k1XpTable, 100)).toBe(75);
    expect(calculateDeathExperience(2, 1, K1_DEATH_EXPERIENCE, k1XpTable, 50)).toBe(37.5);
  });

  it('truncates fractional challenge ratings', () => {
    expect(deathExperienceChallengeRating(3.9, K1_DEATH_EXPERIENCE)).toBe(3);
  });

  it('rates TSL autobalanced creatures from the spawn level plus CRMod', () => {
    const ab = (multiplierSet: number, pcLevelAtSpawn: number, crMod: number, inParty = false) =>
      deathExperienceChallengeRating(20, TSL_DEATH_EXPERIENCE, { multiplierSet, pcLevelAtSpawn, inParty, crMod });
    expect(ab(3, 6, -1)).toBe(5);
    expect(ab(1, 1, -3)).toBe(0);
    expect(ab(5, 0, 4)).toBe(5);
    expect(ab(0, 6, -1)).toBe(20);
    expect(ab(3, 6, -1, true)).toBe(20);
    expect(deathExperienceChallengeRating(20, K1_DEATH_EXPERIENCE, { multiplierSet: 3, pcLevelAtSpawn: 6, inParty: false, crMod: -1 })).toBe(20);
  });

  it('clamps the TSL xptable lookup to row 30 and column 31', () => {
    const cols = ['__rowlabel', 'level', ...Array.from({ length: 51 }, (_, i) => String(i))];
    const row30: Record<string, string> = { level: '31' };
    cols.slice(2).forEach((c) => { row30[c] = String(1000 + Number(c)); });
    const table = { columns: cols, rows: { 30: row30 } };
    expect(calculateDeathExperience(40, 45, TSL_DEATH_EXPERIENCE, table, 100)).toBe(1030);
  });

  it('adds the per-NPC bonus and rounds up', () => {
    expect(deathExperienceAward(250, 0, 2)).toBe(250);
    expect(deathExperienceAward(37.5, 0, 2)).toBe(38);
    expect(deathExperienceAward(100, 10, 2)).toBe(120);
  });
});

describe('applyDeathExperience', () => {
  const player: any = { experience: 2725 };
  const carth: any = { experience: 2180 };

  beforeEach(() => {
    giveXP.mockClear();
    createOnObject.mockClear();
    state.GameKey = GameEngineType.KOTOR;
    state.PartyManager.Player = player;
    state.PartyManager.party = [player, carth];
    state.FactionManager.factions = new Map([[1, faction(1, 0)], [2, faction(2, 100)]]);
    state.TwoDAManager.datatables = new Map<string, unknown>([['xptable', k1XpTable], ['npc', k1Npc]]);
  });

  const enemy = (cr: number, factionId = 1): any => ({ challengeRating: cr, faction: { id: factionId }, multiplierSet: 0, pcLevelAtSpawn: 0 });

  it('awards a hostile kill to the party without the plot XP notice', () => {
    const sith = enemy(3);
    expect(applyDeathExperience(sith)).toBe(250);
    expect(giveXP).toHaveBeenCalledWith(250, false);
    expect(createOnObject).toHaveBeenCalledWith(sith, 'XP 250', expect.anything(), 3000);
  });

  it('gives nothing for friendly creatures, the player or party members', () => {
    expect(applyDeathExperience(enemy(3, 2))).toBe(0);
    expect(applyDeathExperience(enemy(3, 0))).toBe(0);
    expect(applyDeathExperience(player)).toBe(0);
    expect(applyDeathExperience(carth)).toBe(0);
    expect(giveXP).not.toHaveBeenCalled();
    expect(createOnObject).not.toHaveBeenCalled();
  });

  it('skips the floaty when floating numbers are off', () => {
    state.FeedbackMessageManager.GetFeedbackTypeEnabled = () => false;
    expect(applyDeathExperience(enemy(1))).toBe(75);
    expect(createOnObject).not.toHaveBeenCalled();
    state.FeedbackMessageManager.GetFeedbackTypeEnabled = () => true;
  });
});
