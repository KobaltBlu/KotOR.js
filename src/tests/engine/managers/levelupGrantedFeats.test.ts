/**
 * A level-up grants only the class feats listed for the new class level.
 * Feats from lower levels are not back-filled, so Zaalbar (a Scout whose
 * template has no armor proficiencies) gets Uncanny Dodge 2 at Scout 7 and
 * nothing else.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

const feats = [
  { constant: 'FEAT_ARMOR_PROF_LIGHT', granted: 1 },
  { constant: 'FEAT_ARMOR_PROF_MEDIUM', granted: 1 },
  { constant: 'FEAT_UNCANNY_DODGE_1', granted: 4 },
  { constant: 'FEAT_UNCANNY_DODGE_2', granted: 7 },
  { constant: 'FEAT_PICKED', granted: -1 },
];

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { GameKey: 'KOTOR', SWRuleSet: { feats } },
}));

import { LevelUpManager } from '@engine/managers/LevelUpManager';

const scout: any = {
  isFeatAvailable: () => true,
  getFeatStatus: (feat: any) => (feat.granted > 0 ? 3 : 1),
  getFeatGrantedLevel: (feat: any) => feat.granted,
};

const creatureWith = (...owned: number[]): any => ({ getHasFeat: (id: number) => owned.includes(id) });

describe('LevelUpManager.grantedFeatIds', () => {
  it('grants only the feats for the new class level, not missing lower-level ones', () => {
    // Owns Uncanny Dodge 1, lacks both armor proficiencies.
    expect(LevelUpManager.grantedFeatIds(creatureWith(2), scout, 7)).toEqual([3]);
  });

  it('grants nothing on a level with no class feat', () => {
    expect(LevelUpManager.grantedFeatIds(creatureWith(), scout, 6)).toEqual([]);
  });

  it('skips a feat already owned', () => {
    expect(LevelUpManager.grantedFeatIds(creatureWith(3), scout, 7)).toEqual([]);
  });
});
