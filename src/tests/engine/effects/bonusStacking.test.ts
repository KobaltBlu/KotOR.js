/**
 * How ability, skill and saving throw effects from several items and spells
 * add up, and how far.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockState: any = { GameKey: 'KOTOR', SWRuleSet: { racialTypeCount: 7 } };
jest.mock('@engine/runtime/GameState', () => ({ GameState: mockState }));
jest.mock('@engine/module/guards/isItem', () => ({ isItem: (o: any) => !!o?.item }));

import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { CombatFeatType } from '@core/enums/combat/CombatFeatType';
import {
  getAbilityEffectBonus,
  getSavingThrowEffectBonus,
  getSkillEffectBonus,
} from '@engine/effects/effectBonuses';

type Source = { item?: number; spell?: number };
const effect = (type: GameEffectType, ints: number[], { item, spell = -1 }: Source = {}) => ({
  type,
  getInt: (i: number) => ints[i] ?? 0,
  getSpellId: () => spell,
  getCreator: () => (item ? { item: true, id: item } : { id: 1 }),
});
const T = GameEffectType;
const abilityUp = (n: number, from?: Source) => effect(T.EffectAbilityIncrease, [0, n], from);
const abilityDown = (n: number, from?: Source) => effect(T.EffectAbilityDecrease, [0, n], from);
const skillUp = (skill: number, n: number, from?: Source, race = 7) =>
  effect(T.EffectSkillIncrease, [skill, n, race], from);
const skillDown = (skill: number, n: number, from?: Source) => effect(T.EffectSkillDecrease, [skill, n, 7], from);
const saveUp = (n: number, from?: Source) => effect(T.EffectSavingThrowIncrease, [n, 0, 0, 7], from);
const saveDown = (n: number, from?: Source) => effect(T.EffectSavingThrowDecrease, [n, 0, 0, 7], from);

const strength = (...effects: any[]) => getAbilityEffectBonus({ effects } as any, 0);
const skill = (...effects: any[]) => getSkillEffectBonus({ effects } as any, 3);
const save = (...effects: any[]) => getSavingThrowEffectBonus({ effects } as any, 1, 0);

beforeEach(() => { mockState.GameKey = GameEngineType.KOTOR; });

describe('one source counts once', () => {
  it('takes the highest bonus of a spell or item, and adds different ones', () => {
    for(const [sum, up] of [[strength, abilityUp], [save, saveUp]] as const){
      expect(sum(up(2, { spell: 5 }), up(4, { spell: 5 }))).toBe(4);
      expect(sum(up(2, { spell: 5 }), up(4, { spell: 6 }))).toBe(6);
      expect(sum(up(2, { item: 9 }), up(3, { item: 9 }), up(1, { item: 10 }))).toBe(4);
      expect(sum(up(2), up(3))).toBe(5);
    }
    expect(skill(skillUp(3, 2, { spell: 5 }), skillUp(3, 4, { spell: 5 }), skillUp(3, 1))).toBe(5);
  });

  it('adds up every ability penalty, but one skill or save penalty per spell', () => {
    expect(strength(abilityDown(2, { spell: 5 }), abilityDown(3, { spell: 5 }))).toBe(-5);
    expect(skill(skillDown(3, 2, { spell: 5 }), skillDown(3, 3, { spell: 5 }))).toBe(-3);
    expect(save(saveDown(2, { spell: 5 }), saveDown(3, { spell: 5 }))).toBe(-3);
  });
});

describe('skill effects', () => {
  it('count for their skill or for all skills', () => {
    expect(skill(skillUp(3, 2), skillUp(4, 8), skillUp(0xff, 1))).toBe(3);
  });

  it('against one race do not count for an unopposed check', () => {
    expect(skill(skillUp(3, 2, undefined, 5))).toBe(0);
  });
});

describe('limits', () => {
  it('apply to bonuses and penalties separately', () => {
    expect(strength(abilityUp(25), abilityDown(4))).toBe(16);
    expect(strength(abilityDown(40))).toBe(-30);
    expect(skill(skillUp(3, 40), skillDown(3, 5))).toBe(25);
    expect(save(saveUp(30), saveDown(5))).toBe(15);
  });

  it('are higher in TSL', () => {
    mockState.GameKey = GameEngineType.TSL;
    expect(strength(abilityUp(70))).toBe(60);
    expect(strength(abilityDown(100))).toBe(-90);
    expect(skill(skillUp(3, 100))).toBe(90);
    expect(save(saveUp(70))).toBe(60);
  });
});

describe('Survival', () => {
  const bonus = (hp: number) => getSavingThrowEffectBonus({
    effects: [], getHP: () => hp, getMaxHP: () => 100,
    getHasFeat: (feat: number) => feat === CombatFeatType.SURVIVAL,
  } as any, 1, 0);

  it('helps the saves of a badly hurt TSL creature', () => {
    mockState.GameKey = GameEngineType.TSL;
    expect([100, 50, 49, 40, 39, 30, 20, 10, 9, 0].map(bonus)).toEqual([0, 0, 1, 1, 2, 2, 3, 4, 5, 5]);
  });

  it('does nothing in K1', () => {
    expect(bonus(10)).toBe(0);
  });
});
