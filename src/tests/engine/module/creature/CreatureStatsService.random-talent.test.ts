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
    isDead: () => false,
    getFeatRemainingUses: () => 100,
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

describe('CreatureStatsService.getTalentBest', () => {
  afterEach(() => jest.restoreAllMocks());
  const rated = (id: number, category: number, maxCR: number, over: any = {}) => ({ ...feat(id, category), maxCR, ...over });
  const spell = (id: number, category: number, maxCR: number, over: any = {}) => ({ ...power(id, category), maxCR, ...over });
  const powersFirst = () => jest.spyOn(Math, 'random').mockReturnValue(0.1);
  const featsFirst = () => jest.spyOn(Math, 'random').mockReturnValue(0.9);

  it('takes the feat with the highest rating, whatever the limit', () => {
    featsFirst();
    const stats = service([rated(1, 0x1104, 3), rated(2, 0x1104, 12), rated(3, 0x1104, 7)]);
    expect(stats.getTalentBest(0x1104, 5)).toMatchObject({ id: 2 });
    expect(stats.getTalentBest(0x1104, 20)).toMatchObject({ id: 2 });
  });

  it('takes the last fitting power learned', () => {
    powersFirst();
    const stats = service([], [spell(10, 0x1101, 9), spell(49, 0x1101, 2), spell(50, 0x1301, 9)]);
    expect(stats.getTalentBest(0x1101, 20)).toMatchObject({ id: 49 });
  });

  it('matches the category digit by digit, with F as a wildcard', () => {
    powersFirst();
    const stats = service([], [spell(50, 0x1301, 5)]);
    expect(stats.getTalentBest(0x1101, 20)).toBeUndefined();
    expect(stats.getTalentBest(0xf3ff, 20)).toMatchObject({ id: 50 });
  });

  it('leaves out one talent by kind and id', () => {
    featsFirst();
    const stats = service([rated(1, 0x1104, 3), rated(2, 0x1104, 12)], [spell(2, 0x1104, 1)]);
    expect(stats.getTalentBest(0x1104, 20, 0, 1, 2)).toMatchObject({ id: 1 });
    powersFirst();
    expect(stats.getTalentBest(0x1104, 20, 0, 1, 2)).toMatchObject({ objectType: 0x03 });
    expect(stats.getTalentBest(0x1104, 20, 0, 0, 2)).toMatchObject({ objectType: 0x05 });
  });

  it('never offers a feat marked as excluded', () => {
    featsFirst();
    expect(service([rated(1, 0x1104, 3, { exclusion: 1 })]).getTalentBest(0x1104, 20)).toBeUndefined();
  });

  it('gives the dead nothing', () => {
    featsFirst();
    const stats = service([rated(1, 0x1104, 3)]);
    (stats as any).host.isDead = () => true;
    expect(stats.getTalentBest(0x1104, 20)).toBeUndefined();
  });
});
