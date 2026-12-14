/**
 * An Assured Deflection effect written to a save comes back when the save loads,
 * as every effect type does in both games.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import '@engine/runtime/GameState';
import { GameEffectFactory } from '@engine/effects/GameEffectFactory';
import { EffectAssuredDeflection } from '@engine/effects/EffectAssuredDeflection';
import { GameEffectType } from '@core/enums/effects/GameEffectType';

describe('Assured Deflection save round trip', () => {
  it('reloads with its type and return damage', () => {
    const effect = new EffectAssuredDeflection();
    effect.setNumIntegers?.(8);
    effect.setInt(0, 7);
    const loaded = GameEffectFactory.EffectFromStruct(effect.save());
    expect(loaded).toBeInstanceOf(EffectAssuredDeflection);
    expect(loaded.type).toBe(GameEffectType.EffectAssuredDeflection);
    expect(loaded.getInt(0)).toBe(7);
  });
});
