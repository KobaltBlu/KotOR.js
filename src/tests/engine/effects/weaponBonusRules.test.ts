/**
 * Which attack and damage bonuses count for an attack, how they add up, and
 * which effects scripts can list.
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';

const mockRows = [
  {}, ...[1, 2, 3, 4, 5].map((n) => ({ label: String(n), rank: String(n), numdice: '****', die: '****' })),
  { label: '1d4', rank: '6', numdice: '1', die: '4' }, { label: '2d6', rank: '12', numdice: '2', die: '6' },
];
jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    SWRuleSet: { racialTypeCount: 26 },
    TwoDAManager: { datatables: { get: () => ({ rows: mockRows }) } },
  },
}));

import { GameEffectDurationType as D } from '@core/enums/effects/GameEffectDurationType';
import { GameEffectType as T } from '@core/enums/effects/GameEffectType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { getAttackEffectBonus, getDamageIncreaseBonus, getDamageIncreaseBonusesByChannel } from '@engine/effects/effectBonuses';
import { GameState } from '@engine/runtime/GameState';
import { nextListedEffect } from '@engine/nwscript/versusEffect';

const effect = (type: number, ints: number[], spell = -1): any => ({
  type, applied: true, getInt: (i: number) => ints[i] ?? 0, getSpellId: () => spell,
});
const ANY = 26;
const attack = (amount: number, hand = 0, spell = -1, race = ANY, align = 0) =>
  effect(T.EffectAttackIncrease, [amount, hand, race, 0, align], spell);
const damage = (code: number, hand = 0, spell = -1, type = T.EffectDamageIncrease) =>
  effect(type, [code, 4, ANY, 0, 0, hand], spell);
const holder = (...effects: any[]): any => ({ effects });

describe('getAttackEffectBonus', () => {
  it('counts a weapon only for the hand it is in', () => {
    const c = holder(attack(4, 1), attack(1, 2), attack(2, 7));
    expect(getAttackEffectBonus(c, { attackType: 1 })).toBe(4);
    expect(getAttackEffectBonus(c, { attackType: 2 })).toBe(1);
    expect(getAttackEffectBonus(c, { attackType: 7 })).toBe(2);
  });

  it('takes the highest from one spell, and adds different sources', () => {
    expect(getAttackEffectBonus(holder(attack(2, 0, 9), attack(4, 0, 9), attack(1, 0, 10), attack(1), attack(1)))).toBe(7);
  });

  it('counts bonuses against a race or alignment only for such a target', () => {
    const c = holder(attack(3, 1, -1, 5), attack(2, 1, -1, ANY, 3));
    expect(getAttackEffectBonus(c)).toBe(0);
    expect(getAttackEffectBonus(c, { versus: { getRace: () => 5, getGoodEvil: () => 50 } as any })).toBe(3);
    expect(getAttackEffectBonus(c, { versus: { getRace: () => 6, getGoodEvil: () => 10 } as any })).toBe(2);
  });

  it('limits bonuses and penalties separately', () => {
    const penalty = effect(T.EffectAttackDecrease, [5, 0, ANY, 0, 0]);
    expect(getAttackEffectBonus(holder(attack(15), attack(15)))).toBe(20);
    expect(getAttackEffectBonus(holder(attack(15), attack(15), penalty))).toBe(15);
  });
});

describe('getDamageIncreaseBonus', () => {
  it('adds every bonus of the weapon, flat ones once on a critical and dice again', () => {
    const c = holder(damage(3, 1), damage(6, 1));
    expect(getDamageIncreaseBonus(c, { weaponAttackType: 1, maximize: true })).toBe(7);
    expect(getDamageIncreaseBonus(c, { weaponAttackType: 1, maximize: true, critMultiplier: 2 })).toBe(11);
    expect(getDamageIncreaseBonus(c, { weaponAttackType: 1, minimize: true })).toBe(4);
    expect(getDamageIncreaseBonus(c, { weaponAttackType: 2, maximize: true })).toBe(0);
  });

  it('takes the highest from one spell and multiplies it on a critical', () => {
    const c = holder(damage(2, 0, 9), damage(4, 0, 9), damage(1, 0, 10));
    expect(getDamageIncreaseBonus(c)).toBe(5);
    expect(getDamageIncreaseBonus(c, { critMultiplier: 2 })).toBe(10);
  });

  it('only counts the worst penalty of a weapon', () => {
    expect(getDamageIncreaseBonus(holder(
      damage(1, 1, -1, T.EffectDamageDecrease), damage(3, 1, -1, T.EffectDamageDecrease)
    ), { weaponAttackType: 1, critMultiplier: 2 })).toBe(-3);
  });

  describe('on the equipment screen', () => {
    const state = GameState as any;
    afterEach(() => { delete state.GameKey; });
    // Four times 2d6: 8 to 48.
    const strong = [7, 7, 7, 7].map((code) => damage(code, 1));
    const penalty = damage(5, 1, -1, T.EffectDamageDecrease);

    it('limits bonuses to 36 in KotOR before penalties come off', () => {
      state.GameKey = GameEngineType.KOTOR;
      expect(getDamageIncreaseBonus(holder(...strong), { weaponAttackType: 1, maximize: true })).toBe(36);
      expect(getDamageIncreaseBonus(holder(...strong, penalty), { weaponAttackType: 1, maximize: true })).toBe(31);
      // The dice can fall 40 short of the most.
      expect(getDamageIncreaseBonus(holder(...strong), { weaponAttackType: 1, minimize: true })).toBe(-4);
    });

    it('limits them to 108 in TSL', () => {
      state.GameKey = GameEngineType.TSL;
      expect(getDamageIncreaseBonus(holder(...strong), { weaponAttackType: 1, maximize: true })).toBe(48);
      expect(getDamageIncreaseBonus(holder(...strong, ...strong, ...strong), { weaponAttackType: 1, maximize: true })).toBe(108);
      expect(getDamageIncreaseBonus(holder(...strong), { weaponAttackType: 1, minimize: true })).toBe(8);
    });

    it('leaves the damage of an attack unlimited', () => {
      state.GameKey = GameEngineType.KOTOR;
      const dealt = getDamageIncreaseBonusesByChannel(holder(...strong, penalty), { weaponAttackType: 1, maximize: true });
      expect(dealt.reduce((total, amount) => total + amount, 0)).toBe(43);
    });
  });
});

describe('nextListedEffect', () => {
  it('hides worn, inborn and instant effects, icons and hidden ones from scripts', () => {
    const e = (duration: number, extra = {}): any => ({ type: T.EffectImmunity, isExposed: true, getDurationType: () => duration, ...extra });
    const effects = [
      e(D.EQUIPPED), e(D.TEMPORARY), e(D.INNATE), e(D.TEMPORARY, { type: T.EffectIcon }),
      e(D.PERMANENT, { isExposed: false }), e(D.PERMANENT),
    ];
    expect(nextListedEffect(effects, 0)).toBe(1);
    expect(nextListedEffect(effects, 2)).toBe(5);
    expect(nextListedEffect(effects, 6)).toBe(6);
  });
});
