/**
 * How damage wears down limited resistances, reductions and energy shields.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: { GameKey: 'KOTOR' } }));

import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { applyDamageReduction, applyDamageResistance, wouldHurt } from '@engine/combat/damageMitigation';

const ENERGY = 128;
const ION = 2048;

function effect(type: GameEffectType, ...ints: number[]): any {
  return { type, ints, getInt: (i: number) => ints[i] ?? 0, setInt: (i: number, v: number) => { ints[i] = v; }, getSpellId: () => -1 };
}
function target(...effects: any[]): any {
  return { effects, removeEffect(e: any){ this.effects = this.effects.filter((o: any) => o !== e); } };
}
const resistance = (...ints: number[]) => effect(GameEffectType.EffectDamageResistance, ...ints);
const reduction = (...ints: number[]) => effect(GameEffectType.EffectDamageReduction, ...ints);

describe('a limited resistance', () => {
  it('loses the whole hit, not just the part it stopped', () => {
    const pool = resistance(ENERGY, 5, 30);
    expect(applyDamageResistance(target(pool), 12, ENERGY)).toBe(7);
    expect(pool.ints[2]).toBe(18);
  });

  it('meets the hit that empties it with everything left', () => {
    const who = target(resistance(ENERGY, 5, 10));
    expect(applyDamageResistance(who, 12, ENERGY)).toBe(2);
    expect(who.effects).toHaveLength(0);
  });

  it('wears down twice as fast against the damage it is weak to', () => {
    const shield = resistance(ENERGY | ION, 300, 50, ION);
    expect(applyDamageResistance(target(shield), 10, ENERGY)).toBe(0);
    expect(shield.ints[2]).toBe(40);
    expect(applyDamageResistance(target(shield), 10, ION)).toBe(0);
    expect(shield.ints[2]).toBe(20);
  });

  it('wears down faster under a power attack only when it is a TSL shield', () => {
    const shield = resistance(1, 300, 50, ION, 1);
    applyDamageResistance(target(shield), 10, 1, undefined, true);
    expect(shield.ints[2]).toBe(30);
    const plain = resistance(1, 300, 50, ION, 0);
    applyDamageResistance(target(plain), 10, 1, undefined, true);
    expect(plain.ints[2]).toBe(40);
  });

  it('reports what it took and what is left', () => {
    const report = jest.fn();
    applyDamageResistance(target(resistance(ENERGY, 300, 50)), 12, ENERGY, report as any);
    expect(report).toHaveBeenCalledWith(0x42, [12, 38]);
  });
});

describe('a limited reduction', () => {
  it('wears down even when the attack gets past it', () => {
    const pool = reduction(5, 1, 30);
    expect(applyDamageReduction(target(pool), 12, 2)).toBe(12);
    expect(pool.ints[2]).toBe(18);
  });
});

describe('wouldHurt', () => {
  it('counts a nearly spent pool as all it has left', () => {
    expect(wouldHurt(target(resistance(1, 5, 10)), 9, 1)).toBe(true);
    expect(wouldHurt(target(resistance(1, 5, 10)), 10, 1)).toBe(false);
  });
});
