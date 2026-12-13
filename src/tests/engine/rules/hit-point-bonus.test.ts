/**
 * Vitality per level on top of the hit dice: Constitution modifier plus the
 * toughness feats. A level-up adds the hit die and re-applies that bonus
 * across every level, so a level 2 Scoundrel with Constitution 12 and
 * Toughness (16 vitality) reaches 24 at level 3, not 22.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { GameKey: 'KOTOR', SWRuleSet: { feats: [] as any[] } },
}));

import { GameEngineType } from '@core/enums/engine';
import { perLevelHitPointBonus } from '@engine/rules/hit-point-bonus';
import { LevelUpManager } from '@engine/managers/LevelUpManager';
import { GameState } from '@engine/runtime/GameState';

const feats = (...ids: number[]) => (id: number) => ids.includes(id);

describe('perLevelHitPointBonus', () => {
  it('is the Constitution modifier without toughness feats', () => {
    expect(perLevelHitPointBonus(12, feats(), GameEngineType.KOTOR)).toBe(1);
    expect(perLevelHitPointBonus(8, feats(), GameEngineType.KOTOR)).toBe(-1);
    expect(perLevelHitPointBonus(9, feats(), GameEngineType.KOTOR)).toBe(-1);
  });

  it('adds 1 for Toughness, 2 for Master Toughness (not both) and 2 for Wookiee Toughness', () => {
    expect(perLevelHitPointBonus(10, feats(84), GameEngineType.KOTOR)).toBe(1);
    expect(perLevelHitPointBonus(10, feats(84, 124), GameEngineType.KOTOR)).toBe(2);
    expect(perLevelHitPointBonus(10, feats(95), GameEngineType.KOTOR)).toBe(2);
  });

  it('TSL adds War Veteran and the best Wookiee Toughness rank; K1 ignores the TSL feats', () => {
    expect(perLevelHitPointBonus(10, feats(206), GameEngineType.TSL)).toBe(25);
    expect(perLevelHitPointBonus(10, feats(95, 224, 225), GameEngineType.TSL)).toBe(4);
    expect(perLevelHitPointBonus(10, feats(95, 224), GameEngineType.TSL)).toBe(3);
    expect(perLevelHitPointBonus(10, feats(206, 225), GameEngineType.KOTOR)).toBe(0);
  });
});

describe('LevelUpManager.applyLevelUp vitality', () => {
  function scoundrel(level: number, maxHp: number, con: number, featIds: number[]) {
    const cls: any = { id: 2, level, spells: [], addSpell(){}, isFeatAvailable: () => false };
    const creature: any = {
      classes: [cls], maxHitPoints: maxHp, maxForcePoints: 0, forcePoints: 0, con, skills: [], levelStats: [],
      getCON(){ return this.con; },
      getHasFeat: (id: number) => featIds.includes(id),
      getHasSpell: () => false,
      addFeat(f: any){ featIds.push(f.id ?? f); },
      getMaxHP(){ return this.maxHitPoints; },
      setHP(v: number){ this.hp = v; },
    };
    return creature;
  }

  function draft(over: any = {}): any {
    return {
      classId: 2, newClassLevel: 3, newTotalLevel: 3, attributeIndex: -1, hpChange: 6, fpChange: 0,
      skillRankChanges: [], skillPointsRemaining: 0, feats: [], spellsAdded: [], spellsRemoved: [], grantedSpells: [],
      skillPointsBudget: 0, featPicksRemaining: 0, powerPicksRemaining: 0, ...over,
    };
  }

  it('adds the hit die plus the per-level Constitution and Toughness bonus, and heals to full', () => {
    (GameState as any).GameKey = GameEngineType.KOTOR;
    const pc = scoundrel(2, 16, 12, [84]);
    jest.spyOn(LevelUpManager, 'fireOnPlayerLevelUp').mockImplementation(() => {});
    expect(LevelUpManager.applyLevelUp(pc, draft())).toBe(true);
    expect(pc.maxHitPoints).toBe(24);
    expect(pc.hp).toBe(24);
  });

  it('a Constitution raise that lifts the modifier counts for every level', () => {
    (GameState as any).GameKey = GameEngineType.KOTOR;
    // Level 3 -> 4, Constitution 13 -> 14 (modifier 1 -> 2), no feats: +6 die, +1 x 3 earlier levels, +2 new.
    const pc = scoundrel(3, 21, 13, []);
    jest.spyOn(LevelUpManager, 'fireOnPlayerLevelUp').mockImplementation(() => {});
    expect(LevelUpManager.applyLevelUp(pc, draft({ newClassLevel: 4, newTotalLevel: 4, attributeIndex: 2 }))).toBe(true);
    expect(pc.con).toBe(14);
    expect(pc.maxHitPoints).toBe(21 + 6 + 2 * 4 - 1 * 3);
  });
});
