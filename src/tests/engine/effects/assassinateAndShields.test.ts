/**
 * TSL one-shot effects of Assassin Protocol and Shield Breaker.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/combat/combatLog', () => ({ logDamage: () => {} }));
jest.mock('@engine/combat/damageMitigation', () => ({}));
jest.mock('@engine/combat/difficultySettings', () => ({}));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: () => true }));

import { DamageType } from '@core/enums/combat/DamageType';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import '@engine/effects/GameEffect';
import { EffectAssassinate } from '@engine/effects/EffectAssassinate';
import { EffectDestroyShields } from '@engine/effects/EffectDestroyShields';

function assassinate(rank: number, hp: number){
  const added: any[] = [];
  const effect = new EffectAssassinate();
  effect.setInt(0, rank);
  effect.object = { getHP: () => hp, addEffect: (e: any) => added.push(e) } as any;
  effect.onApply();
  return { effect, added };
}

describe('EffectAssassinate', () => {
  it.each([[1, 25], [2, 33], [3, 50]])('rank %i takes %i of the last 100 points, past every protection', (rank, amount) => {
    const { added } = assassinate(rank, 100);
    expect(added).toHaveLength(1);
    expect(added[0].getInt(DamageType.ACID)).toBe(amount);
    expect([added[0].getInt(19), added[0].getInt(20)]).toEqual([1, 1]);
  });

  it('leaves the last points alone', () => {
    expect(assassinate(1, 3).added).toEqual([]);
  });
});

describe('EffectDestroyShields', () => {
  it('takes only energy shields', () => {
    const shield = { type: GameEffectType.EffectForceShield };
    const other = { type: GameEffectType.EffectDamageResistance };
    const removeEffect = jest.fn();
    const effect = new EffectDestroyShields();
    effect.object = { effects: [other, shield], removeEffect } as any;
    effect.onApply();
    expect(removeEffect.mock.calls).toEqual([[shield]]);
  });
});

it('neither stays on the target, where a save would replay it', () => {
  expect(new EffectAssassinate().discardAfterApply).toBe(true);
  expect(new EffectDestroyShields().discardAfterApply).toBe(true);
});
