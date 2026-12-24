/**
 * Vitality per level on top of the hit dice: Constitution modifier plus the
 * toughness feats.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';

import { GameEngineType } from '@core/enums/engine';
import { perLevelHitPointBonus } from '@engine/rules/hitPointBonus';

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
