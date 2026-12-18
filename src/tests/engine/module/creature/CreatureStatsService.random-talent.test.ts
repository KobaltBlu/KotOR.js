/**
 * GetCreatureTalentRandom picks a random feat or Force power whose category
 * fits, never a skill.
 *
 * kas_m25aa: the ritual beast's combat round asks for a ranged feat
 * (category 0x1111). It has none, but skills (category 0) matched, so it got
 * a skill, ActionUseTalentOnObject did nothing with it, and the beast stood
 * idle in front of the party instead of attacking.
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { CreatureStatsService } from '@engine/module/creature/CreatureStatsService';
import { createTestRuntimeContext } from '@engine/runtime/context';

const feat = (id: number, category: number) => ({ id, objectType: 0x05, category });
const power = (id: number, category: number) => ({ id, objectType: 0x03, category });
const skill = (id: number) => ({ id, objectType: 0x09, category: 0 });

function service(feats: any[], spells: any[] = [], skills: any[] = [skill(0), skill(1), skill(2)]){
  const host = {
    feats,
    skills,
    classes: [{ getSpells: () => spells }],
    equipment: {},
    getTalents(){ return [...spells, ...feats, ...skills]; },
    getFP: () => 100,
    getAdjustedForcePointCost: () => 0,
  };
  return new CreatureStatsService(host as any, createTestRuntimeContext());
}

describe('CreatureStatsService.getRandomTalent', () => {
  afterEach(() => jest.restoreAllMocks());

  it('returns nothing when no feat or power fits, even though skills exist', () => {
    const stats = service([feat(8, -1), feat(11, 0x1104)]);
    for(const roll of [0.1, 0.9]){
      jest.spyOn(Math, 'random').mockReturnValue(roll);
      expect(stats.getRandomTalent(0x1111, 0)).toBeUndefined();
    }
  });

  it('picks a fitting feat', () => {
    jest.spyOn(Math, 'random').mockReturnValue(0.9);
    const stats = service([feat(8, -1), feat(26, 0x1111)]);
    expect(stats.getRandomTalent(0x1111)).toMatchObject({ id: 26 });
  });

  it('falls back to the other kind when the first has no match', () => {
    const stats = service([feat(26, 0x1111)], [power(9, 0x2201)]);
    jest.spyOn(Math, 'random').mockReturnValue(0.1);
    expect(stats.getRandomTalent(0x1111)).toMatchObject({ id: 26 });
    jest.spyOn(Math, 'random').mockReturnValue(0.9);
    expect(stats.getRandomTalent(0x2201)).toMatchObject({ id: 9 });
  });

  it('treats an F digit in the wanted category as a wildcard', () => {
    expect(CreatureStatsService.talentCategoryFits(0x1104, 0xf1ff)).toBe(true);
    expect(CreatureStatsService.talentCategoryFits(0x2104, 0xf1ff)).toBe(true);
    expect(CreatureStatsService.talentCategoryFits(0x1204, 0xf1ff)).toBe(false);
    expect(CreatureStatsService.talentCategoryFits(0x1104, 0x1111)).toBe(false);
    expect(CreatureStatsService.talentCategoryFits(0x1111, 0x1111)).toBe(true);
  });
});
