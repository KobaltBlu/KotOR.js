/**
 * What immunities, weaknesses and the toughness feats take off a hit.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: { GameKey: 'KOTOR' } }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { applyDamageImmunity, applyDamageResistance, mitigateDamageAmount, wouldHurt } from '@engine/combat/damageMitigation';
import { GameState } from '@engine/runtime/GameState';

const SLASH = 4, COLD = 32, FIRE = 256;
const effect = (type: GameEffectType, ...ints: number[]): any => (
  { type, getInt: (i: number) => ints[i] ?? 0, setInt: (i: number, v: number) => { ints[i] = v; }, getSpellId: () => -1 }
);
const immune = (...ints: number[]) => effect(GameEffectType.EffectDamageImmunityIncrease, ...ints);
const weak = (...ints: number[]) => effect(GameEffectType.EffectDamageImmunityDecrease, ...ints);
const target = (effects: any[], feats: number[] = []): any => (
  { effects, removeEffect: jest.fn(), getHasFeat: (id: number) => feats.includes(id) }
);

beforeEach(() => { (GameState as any).GameKey = GameEngineType.KOTOR; });

describe('damage immunity', () => {
  it.each([
    ['adds up for one kind of damage', [immune(FIRE, 30), immune(FIRE, 20)], 20, FIRE, 10],
    ['raises the damage of a weak target', [weak(FIRE, 50)], 20, FIRE, 30],
    ['doubles the damage at most', [weak(FIRE, 300)], 20, FIRE, 40],
    ['nets a weakness against an immunity', [immune(FIRE, 50), weak(FIRE, 75)], 20, FIRE, 25],
    ['stops everything at 100', [immune(FIRE, 150)], 20, FIRE, 0],
    ['stops 1 point at least', [immune(FIRE, 5)], 10, FIRE, 9],
    ['drops fractions of what it stops', [immune(FIRE, 50)], 15, FIRE, 8],
    ['ignores other kinds', [immune(COLD, 50)], 20, FIRE, 20],
    ['uses the lowest of two kinds', [immune(FIRE, 80), immune(COLD, 30)], 100, FIRE | COLD, 70],
    ['passes over a kind without any', [immune(FIRE, 80)], 100, FIRE | COLD, 20],
  ] as [string, any[], number, number, number][])('%s', (_, effects, damage, flags, left) => {
    expect(applyDamageImmunity(target(effects), damage, flags)).toBe(left);
  });

  it('tells no one about a weakness', () => {
    const report = jest.fn();
    applyDamageImmunity(target([weak(FIRE, 50)]), 20, FIRE, report as any);
    expect(report).not.toHaveBeenCalled();
  });
});

describe('toughness', () => {
  it.each([
    [[123], 18], [[95], 18], [[95, 123], 16], [[124], 20], [[], 20],
  ])('K1 feats %j leave %i of 20', (feats, left) => {
    expect(applyDamageResistance(target([], feats), 20, SLASH)).toBe(left);
  });

  it.each([
    [[150], 100, 95], [[170], 100, 90], [[150, 152], 100, 85],
    [[123], 10, 8], [[123], 100, 90], [[152, 123], 100, 77],
    [[95], 100, 98], [[95, 224], 105, 95], [[95, 224, 225], 108, 90], [[225], 5, 0],
  ])('TSL feats %j on %i leave %i', (feats, damage, left) => {
    (GameState as any).GameKey = GameEngineType.TSL;
    expect(applyDamageResistance(target([], feats), damage, SLASH)).toBe(left);
  });

  it('comes on top of a resistance, whose pool still wears by the whole hit', () => {
    const pool = effect(GameEffectType.EffectDamageResistance, SLASH, 5, 50);
    expect(applyDamageResistance(target([pool], [123]), 20, SLASH)).toBe(13);
    expect(pool.getInt(2)).toBe(30);
  });

  it('counts after an immunity, also when judging whether a hit would hurt', () => {
    expect(mitigateDamageAmount(target([immune(SLASH, 50)], [123]), 20, SLASH)).toBe(8);
    expect(wouldHurt(target([], [95, 123]), 4, SLASH)).toBe(false);
    expect(wouldHurt(target([], [95, 123]), 5, SLASH)).toBe(true);
  });
});
