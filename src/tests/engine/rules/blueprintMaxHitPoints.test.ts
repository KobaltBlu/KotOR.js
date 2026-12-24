/**
 * Companions and other creatures get their maximum vitality from base
 * vitality + level x (Constitution modifier + toughness feats); the
 * blueprint's stored maximum is not used: a level 16 creature with base 250
 * and Con 16 spawns with 298 whatever maximum its blueprint stores.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine';
import { blueprintMaxHitPoints } from '@engine/rules/hitPointBonus';

const feats = (...ids: number[]) => (id: number) => ids.includes(id);

describe('blueprintMaxHitPoints', () => {
  it('is base + level x Constitution modifier', () => {
    expect(blueprintMaxHitPoints(250, 16, 16, feats(), GameEngineType.KOTOR)).toBe(298);
  });

  it('adds the toughness feats for every level', () => {
    expect(blueprintMaxHitPoints(100, 10, 12, feats(84), GameEngineType.KOTOR)).toBe(120);
    expect(blueprintMaxHitPoints(100, 10, 10, feats(206), GameEngineType.TSL)).toBe(350);
  });

  it('never drops below one point per level plus the feat bonus', () => {
    expect(blueprintMaxHitPoints(2, 5, 6, feats(), GameEngineType.KOTOR)).toBe(5);
    expect(blueprintMaxHitPoints(2, 5, 6, feats(84), GameEngineType.KOTOR)).toBe(10);
  });
});
