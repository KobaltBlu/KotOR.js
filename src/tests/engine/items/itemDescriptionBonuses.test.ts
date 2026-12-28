import '@engine/module';
import { afterEach, beforeEach, describe, expect, test } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ModuleItemProperty as P } from '@core/enums/module/ModuleItemProperty';
import { Item } from '@engine/module/Item';
import { GameState } from '@engine/runtime/GameState';

const TLK: Record<number, string> = {
  31385: 'Damage', 38566: 'Attack Bonus', 38571: 'Critical Threat', 38593: 'Defense', 38552: 'Physical', 38553: 'Universal', 1395: 'vs.',
  32172: 'none', 672: 'Damage Bonus', 673: 'Damage Bonus vs Alignment', 674: 'Damage Bonus vs Race', 675: 'Damage Immunity',
  677: 'Damage Reduction', 659: 'Attribute Bonus', 700: 'Attack Bonus', 686: 'Immunity',
  129930: 'Attack +', 129931: 'Damage +', 129933: 'Damage vs. Align',
  729: 'Bludgeoning', 730: 'Piercing', 731: 'Slashing', 735: 'Electrical', 736: 'Ion', 727: 'Light Side', 728: 'Dark Side',
  935: 'Bonus +2', 954: 'Soak5', 1: '1', 2: '2', 3: '3', 10: 'Droid', 11: 'Human', 12: 'Strength',
};

const row = (values: Record<number, Record<string, unknown>>) => ({ rows: values });

describe('what an item description adds up', () => {
  const state = GameState as any;
  let saved: any;

  beforeEach(() => {
    saved = { tlk: state.TLKManager, tables: state.TwoDAManager, rules: state.SWRuleSet, key: state.GameKey };
    state.GameKey = GameEngineType.KOTOR;
    state.TLKManager = { GetStringById: (id: number) => ({ Value: TLK[id] ?? '' }) };
    state.TwoDAManager = { datatables: new Map<string, any>([
      ['iprp_damagetype', row({ 0: { name: 729 }, 1: { name: 730 }, 2: { name: 731 }, 7: { name: 735 }, 11: { name: 736 } })],
      ['iprp_aligngrp', row({ 2: { name: 727 }, 3: { name: 728 } })],
      ['racialtypes', row({ 5: { name: 10 }, 6: { name: 11 } })],
      ['iprp_protection', row({ 1: { name: 935 } })],
      ['iprp_abilities', row({ 0: { name: 12 } })],
      ['plain', row({ 1: { name: 1 }, 2: { name: 2 }, 3: { name: 3 } })],
      ['soak', row({ 1: { name: 954 } })],
    ]) };
    const def = (name: number, sub = '', cost = 1) => ({ name, subtyperesref: sub, costtableresref: cost, param1resref: -1, hasSubType: () => !!sub });
    state.SWRuleSet = {
      costTables: { 1: { name: 'plain' }, 6: { name: 'soak' } },
      itemPropsDef: {
        [P.Ability]: def(659, 'IPRP_ABILITIES'), [P.Damage]: def(672, 'IPRP_DAMAGETYPE'),
        [P.DamageAlignmentGroup]: def(673, 'IPRP_ALIGNGRP'), [P.DamageRacialGroup]: def(674, 'racialtypes'),
        [P.DamageImmunity]: def(675, 'IPRP_DAMAGETYPE'), [P.DamageReduced]: def(677, 'IPRP_PROTECTION', 6),
        [P.AttackBonus]: def(700), [P.AttackBonusRacialGroup]: def(702, 'racialtypes'),
      },
    };
  });

  afterEach(() => {
    state.TLKManager = saved.tlk; state.TwoDAManager = saved.tables; state.SWRuleSet = saved.rules; state.GameKey = saved.key;
  });

  type Prop = [id: number, sub: number, cost: number, upgrade?: number];
  const item = (props: Prop[], base: Record<string, unknown> = {}) => Object.assign(Object.create(Item.prototype), {
    baseItem: { itemType: 1, weaponType: 1, damageFlags: 4, numDice: 1, dieToRoll: 8, criticalThreat: 1, criticalHitMultiplier: 2, ...base },
    baseItemId: 2, upgrades: 0, stackSize: 1, getDescription: () => 'END',
    properties: props.map(([propertyName, subType, costValue, upgradeType = 255]) => ({
      propertyName, subType, costValue, param1Value: 255, upgradeType, useable: 1, isUseable: () => upgradeType === 255,
    })),
  }) as Item;
  const text = (props: Prop[], base?: Record<string, unknown>) => item(props, base).getPropertyDescription();

  test('a weapon without damage still lists its bonuses', () => {
    const props: Prop[] = [[P.DamageNone, 0, 0], [P.Damage, 7, 2]];
    expect(text(props)).toContain('Damage: 0\nDamage Bonus: +2 Electrical\n\n');
    state.GameKey = GameEngineType.TSL;
    expect(text(props)).toContain('Damage: 1\nDamage Bonus: +2 Electrical\n\n');
  });

  test('physical bonuses the weapon does not deal itself are added up', () => {
    const bonuses: Prop[] = [[P.Damage, 0, 1], [P.Damage, 11, 3], [P.Damage, 1, 2]];
    expect(text(bonuses)).toContain('Damage Bonus: +3 Physical, +3 Ion\n\n');
  });

  test('a physical bonus after one of the weapon type has no line of its own', () => {
    expect(text([[P.Damage, 2, 1], [P.Damage, 0, 2]])).not.toContain('Damage Bonus');
  });

  test('damage reduction stands between the bonuses against a race and the others', () => {
    expect(text([[P.Damage, 7, 1], [P.DamageReduced, 1, 1], [P.DamageRacialGroup, 5, 2]])).toContain(
      'Damage Bonus vs Race: +2 vs. Droid\n\nDamage Reduction: +2 (Soak5)\n\nDamage Bonus: +1 Electrical\n\n');
  });

  test('TSL leaves no blank line after damage against an alignment', () => {
    const props: Prop[] = [[P.DamageAlignmentGroup, 3, 2], [P.Damage, 7, 1]];
    expect(text(props)).toContain('vs. Dark Side\n\nDamage Bonus: ');
    state.GameKey = GameEngineType.TSL;
    expect(text(props)).toContain('vs. Dark Side\nDamage Bonus: ');
  });

  test('attack bonuses against the same race share a line', () => {
    expect(text([[P.AttackBonusRacialGroup, 5, 1], [P.AttackBonusRacialGroup, 6, 3], [P.AttackBonusRacialGroup, 5, 2]]))
      .toContain('Attack Bonus: +3 vs. Droid\n+3 vs. Human\n');
  });

  test('K1 shows the best critical damage bonus, TSL all of them', () => {
    const props: Prop[] = [[P.Massive_Criticals, 0, 1], [P.Massive_Criticals, 0, 3]];
    expect(text(props)).toContain('+3-3');
    state.GameKey = GameEngineType.TSL;
    expect(text(props)).toContain('+4-4');
  });

  test('a better resistance hides the weaker one', () => {
    const shown = text([[P.DamageImmunity, 7, 1], [P.DamageImmunity, 7, 3], [P.DamageImmunity, 11, 1]]);
    expect(shown.match(/Damage Immunity: .*/g)).toEqual([
      'Damage Immunity: 3 vs. Electrical', 'Damage Immunity: 1 vs. Ion',
    ]);
  });

  test('only the first defense penalty counts, and only when no other is worse', () => {
    const defense = (...props: Prop[]) => /Defense: (-?\d+)/.exec(text(props, { baseAC: 10 }))?.[1];
    expect(defense([P.DecreaseAC, 0, 3], [P.DecreaseAC, 0, 1])).toBe('7');
    expect(defense([P.DecreaseAC, 0, 1], [P.DecreaseAC, 0, 3])).toBe('10');
  });

  test('a component names its amount first, in short words', () => {
    state.GameKey = GameEngineType.TSL;
    expect(item([
      [P.Damage, 0, 2], [P.Damage, 1, 2], [P.Damage, 2, 2, 3], [P.AttackBonus, 0, 1], [P.Ability, 0, 1],
      [P.DamageImmunity, 7, 3], [P.CastSpell, 0, 1], [P.DamageAlignmentGroup, 3, 1], [P.DamageReduced, 1, 1],
    ]).getPropertiesOnlyDescription()).toBe(
      'Damage +2, Physical\nAttack +1\n1 Strength\nImmunity: 3, Electrical\nDamage vs. Align: 1\n');
  });

  test('a weapon with no damage kind counts as universal in K1 and bludgeoning in TSL', () => {
    const plain = item([], { damageFlags: 0 });
    expect(plain.getBaseDamageType()).toBe(3);
    state.GameKey = GameEngineType.TSL;
    expect(plain.getBaseDamageType()).toBe(0);
  });
});
