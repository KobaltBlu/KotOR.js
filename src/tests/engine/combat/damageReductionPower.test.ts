/**
 * What a weapon hit needs to get past damage reduction.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: { GameKey: 'KOTOR' } }));

import { CombatAttackData } from '@engine/combat/CombatAttackData';
import { mitigateDamageAmount } from '@engine/combat/damageMitigation';
import { GameEffectType } from '@core/enums/effects/GameEffectType';

const effect = (type: GameEffectType, ...ints: number[]) => ({ type, applied: true, getInt: (i: number) => ints[i] ?? 0, setInt(){} });
const attacker = (...effects: any[]): any => ({ effects });
const reduced = (power: number): any => ({ effects: [effect(GameEffectType.EffectDamageReduction, 10, power, 0)] });

/** 20 damage dealt by this attacker to a target with reduction 10. */
function hit(from: any, reductionPower: number): number {
  const target = reduced(reductionPower);
  return mitigateDamageAmount(target, 20, 1, new CombatAttackData().getDamagePower(from, target));
}

describe('damage reduction', () => {
  it('stops a hit without attack bonuses', () => {
    expect(hit(attacker(), 3)).toBe(10);
  });

  it('is passed by attack bonuses that reach its power', () => {
    expect(hit(attacker(effect(GameEffectType.EffectAttackIncrease, 2)), 3)).toBe(10);
    expect(hit(attacker(effect(GameEffectType.EffectAttackIncrease, 3)), 3)).toBe(20);
  });

  it('gives no special meaning to a bonus of 6', () => {
    expect(hit(attacker(effect(GameEffectType.EffectAttackIncrease, 6)), 8)).toBe(10);
  });

  it('is passed by a net attack penalty', () => {
    expect(hit(attacker(effect(GameEffectType.EffectAttackDecrease, 2)), 3)).toBe(20);
  });
});
