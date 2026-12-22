/**
 * A level-up refills vitality but not Force points: current Force points
 * grow only by the rise in the maximum. A guardian at 16/16 FP levelling to
 * a 20 FP maximum ends at 20/20; one at 6/16 ends at 10/20.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { GameKey: 'KOTOR', SWRuleSet: { feats: [] as any[] } },
}));

import { LevelUpManager } from '@engine/managers/LevelUpManager';

function guardian(currentForce: number): any {
  const cls = { id: 5, level: 4, spells: [] as any[], addSpell: jest.fn() };
  const creature: any = {
    classes: [cls],
    maxHitPoints: 104,
    maxForcePoints: 16,
    forcePoints: 16,
    currentForce,
    skills: [],
    levelStats: [],
    getCON: () => 12,
    getHasFeat: () => false,
    getHasSpell: () => false,
    addFeat: jest.fn(),
    getMaxHP(){ return this.maxHitPoints; },
    setHP: jest.fn(),
    getMaxFP(){ return this.maxForcePoints; },
  };
  return creature;
}

function draft(): any {
  return {
    classId: 5,
    newClassLevel: 5,
    hpChange: 12,
    fpChange: 4,
    attributeIndex: -1,
    hasAbilityStep: false,
    hasFeatsStep: false,
    hasPowersStep: false,
    featPicksRemaining: 0,
    powerPicksRemaining: 0,
    skillRankChanges: [],
    skillPointsRemaining: 0,
    feats: [],
    spellsAdded: [],
    spellsRemoved: [],
    grantedSpells: [],
  };
}

describe('LevelUpManager.applyLevelUp Force points', () => {
  jest.spyOn(LevelUpManager, 'fireOnPlayerLevelUp').mockImplementation(() => {});
  jest.spyOn(LevelUpManager, 'grantedFeatIds').mockReturnValue([]);

  it('adds the rise in maximum Force points to the current pool', () => {
    const creature = guardian(16);
    expect(LevelUpManager.applyLevelUp(creature, draft())).toBe(true);
    expect(creature.maxForcePoints).toBe(20);
    expect(creature.currentForce).toBe(20);
  });

  it('does not refill spent Force points', () => {
    const creature = guardian(6);
    LevelUpManager.applyLevelUp(creature, draft());
    expect(creature.currentForce).toBe(10);
  });
});
