/**
 * What worn items do to their wearer, by property and slot.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockTables: Record<string, any> = {
  iprp_bonuscost: { rows: [0, 1, 2, 3, 4, 5].map((value) => ({ value })) },
  iprp_meleecost: { rows: [0, 1, 2, 3, 4, 5].map((value) => ({ value })) },
  iprp_immuncost: { rows: [{ value: '****' }, { value: '5' }, { value: '10' }, { value: '25' }, { value: '50' }] },
  iprp_soakcost: { rows: [{ amount: '****' }, { amount: '5' }, { amount: '10' }] },
  iprp_resistcost: { rows: [{ amount: '****' }, { amount: '5' }, { amount: '10' }] },
  iprp_srcost: { rows: [{ value: '10' }, { value: '12' }] },
  iprp_neg5cost: { rows: [0, -1, -2, -3].map((value) => ({ value })) },
  iprp_neg10cost: { rows: [0, -1, -2, -3].map((value) => ({ value })) },
  iprp_damvulcost: { rows: [{ value: '****' }, { value: '5' }, { value: '10' }] },
};
const RACES = 26;
const mockState: any = {
  GameKey: 'K1',
  SWRuleSet: {
    racialTypeCount: RACES,
    costTables: {
      1: { name: 'IPRP_BONUSCOST' }, 2: { name: 'IPRP_MELEECOST' }, 5: { name: 'IPRP_IMMUNCOST' },
      6: { name: 'IPRP_SOAKCOST' }, 7: { name: 'IPRP_RESISTCOST' }, 11: { name: 'IPRP_SRCOST' },
      20: { name: 'IPRP_NEG5COST' }, 21: { name: 'IPRP_NEG10COST' }, 22: { name: 'IPRP_DAMVULCOST' },
    },
  },
  TwoDAManager: { datatables: { get: (name: string) => mockTables[name] } },
};
jest.mock('@engine/runtime/GameState', () => ({ GameState: mockState }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameEffectDurationType } from '@core/enums/effects/GameEffectDurationType';
import { GameEffectType as T } from '@core/enums/effects/GameEffectType';
import { ModuleCreatureArmorSlot as Slot } from '@core/enums/module/ModuleCreatureArmorSlot';
import { ModuleItemProperty as P } from '@core/enums/module/ModuleItemProperty';
import { createEquippedItemEffects, getSlotAttackType } from '@engine/items/equippedItemEffects';

/** Records what is set, standing in for every effect class. */
function fakeEffect(type: number){
  return class {
    type = type; ints: number[] = []; creator: any; duration: any;
    setInt(i: number, v: number){ this.ints[i] = v; }
    getInt(i: number){ return this.ints[i] ?? 0; }
    setCreator(c: any){ this.creator = c; }
    setDurationType(d: any){ this.duration = d; }
  };
}

beforeEach(() => {
  mockState.GameKey = GameEngineType.KOTOR;
  mockState.GameEffectFactory = new Proxy({}, { get: (_, name: string) => fakeEffect((T as any)[name]) });
});

function makeItem(props: Array<{ name: number; sub?: number; cost?: number; table?: number; param?: number; on?: boolean }>, wield = 0): any {
  return {
    getDamageFlags: () => 4,
    getWeaponWield: () => wield,
    properties: props.map((p) => ({
      propertyName: p.name, subType: p.sub ?? 0, costValue: p.cost ?? 0, costTable: p.table ?? 0,
      param1Value: p.param ?? 0, isUseable: () => p.on ?? true,
    })),
  };
}
const list = (item: any, slot: number): any[] =>
  createEquippedItemEffects(item, slot).map((e: any) => [e.type, Array.from(e.ints, (v) => v ?? 0)]);

describe('Defense from worn items', () => {
  const ANY = 0x4007;

  it('works from any slot, as a dodge bonus', () => {
    expect(list(makeItem([{ name: P.Armor, cost: 2 }]), Slot.BELT)).toEqual([[T.EffectACIncrease, [0, 2, RACES, 0, 0, ANY]]]);
  });

  it('keeps bonuses against an alignment, a race or a kind of damage to those', () => {
    const item = makeItem([
      { name: P.ArmorAlignmentGroup, sub: 3, cost: 1 }, { name: P.ArmorRacialGroup, sub: 5, cost: 2 }, { name: P.ArmorDamageType, sub: 2, cost: 1 },
    ]);
    expect(list(item, Slot.LEFTARMBAND)).toEqual([
      [T.EffectACIncrease, [0, 1, RACES, 0, 3, ANY]],
      [T.EffectACIncrease, [0, 2, 5, 0, 0, ANY]],
      [T.EffectACIncrease, [0, 1, RACES, 0, 0, 2]],
    ]);
  });

  it('lowers the kind of Defense the penalty names', () => {
    expect(list(makeItem([{ name: P.DecreaseAC, sub: 2, cost: 1 }]), Slot.ARMOR)).toEqual([[T.EffectACDecrease, [2, 1, RACES, 0, 0, ANY]]]);
  });
});

describe('createEquippedItemEffects', () => {
  it('makes effects that last while worn and belong to the item', () => {
    const item = makeItem([{ name: P.ImprovedSavingThrows, cost: 3 }]);
    const [effect] = createEquippedItemEffects(item, Slot.BELT) as any[];
    expect(effect.duration).toBe(GameEffectDurationType.EQUIPPED);
    expect(effect.creator).toBe(item);
    expect(effect.type).toBe(T.EffectSavingThrowIncrease);
    expect(effect.ints).toEqual([3, 0, 0, RACES]);
  });

  it('limits weapon bonuses to the hand the weapon is in', () => {
    const item = makeItem([{ name: P.Enhancement, cost: 2 }]);
    for(const [slot, hand] of [[Slot.RIGHTHAND, 1], [Slot.LEFTHAND, 2], [Slot.CLAW1, 3], [Slot.ARMS, 7], [Slot.BELT, 0]]){
      expect(getSlotAttackType(slot)).toBe(hand);
      expect(list(item, slot)).toEqual([
        [T.EffectAttackIncrease, [2, hand, RACES, 0, 0]],
        [T.EffectDamageIncrease, [2, 4, RACES, 0, 0, hand]],
      ]);
    }
  });

  it('counts a double-bladed weapon for both hands, but its other properties once', () => {
    const item = makeItem([{ name: P.AttackBonus, cost: 1 }, { name: P.Regeneration, cost: 1 }], 3);
    expect(list(item, Slot.RIGHTHAND)).toEqual([
      [T.EffectAttackIncrease, [1, 1, RACES, 0, 0]],
      [T.EffectAttackIncrease, [1, 2, RACES, 0, 0]],
      [T.EffectRegenerate, [1, 6000, 0, 0, P.Regeneration]],
    ]);
  });

  it('keeps every damage bonus of a weapon', () => {
    const item = makeItem([{ name: P.Damage, sub: 2, cost: 3 }, { name: P.Damage, sub: 8, cost: 7 }]);
    expect(list(item, Slot.RIGHTHAND)).toEqual([
      [T.EffectDamageIncrease, [3, 1 << 2, RACES, 0, 0, 1]],
      [T.EffectDamageIncrease, [7, 1 << 8, RACES, 0, 0, 1]],
    ]);
  });

  it('limits bonuses against a race or alignment to it', () => {
    expect(list(makeItem([{ name: P.DamageRacialGroup, sub: 5, cost: 6, param: 2 }]), Slot.RIGHTHAND))
      .toEqual([[T.EffectDamageIncrease, [6, 1 << 2, 5, 0, 0, 1]]]);
    expect(list(makeItem([{ name: P.AttackBonusAlignmentGroup, sub: 3, cost: 1 }]), Slot.RIGHTHAND))
      .toEqual([[T.EffectAttackIncrease, [1, 1, RACES, 0, 3]]]);
  });

  it('turns penalties into decreases', () => {
    expect(list(makeItem([
      { name: P.AttackPenalty, cost: 2 }, { name: P.DecreasedSkill, sub: 3, cost: 2 }, { name: P.ReducedSavingThrows, cost: 1 },
    ]), Slot.RIGHTHAND)).toEqual([
      [T.EffectAttackDecrease, [2, 1, RACES, 0, 0]],
      [T.EffectSkillDecrease, [3, 2, RACES]],
      [T.EffectSavingThrowDecrease, [1, 0, 0, RACES]],
    ]);
  });

  it('gives protections, immunities, feats, skills and deflection', () => {
    expect(list(makeItem([
      { name: P.DamageImmunity, sub: 7, cost: 4, table: 5 },
      { name: P.Damage_Vulnerability, sub: 7, cost: 2 },
      { name: P.DamageReduced, sub: 1, cost: 2 },
      { name: P.DamageResist, sub: 8, cost: 1 },
      { name: P.Immunity, sub: 1 },
      { name: P.ImprovedMagicResist, cost: 1 },
      { name: P.ImprovedSavingThrowsSpecific, sub: 3, cost: 2 },
      { name: P.BonusFeats, sub: 36 },
      { name: P.Skill, sub: 5, cost: 4 },
      { name: P.Blaster_Bolt_Deflect_Increase, cost: 5 },
      { name: P.Regeneration_Force_Points, cost: 1 },
    ]), Slot.BELT)).toEqual([
      [T.EffectDamageImmunityIncrease, [1 << 7, 50]],
      [T.EffectDamageImmunityDecrease, [1 << 7, 10]],
      [T.EffectDamageReduction, [10, 2]],
      [T.EffectDamageResistance, [1 << 8, 5]],
      [T.EffectImmunity, [29, RACES]],
      [T.EffectImmunity, [19, RACES]],
      [T.EffectForceResistanceIncrease, [12]],
      [T.EffectSavingThrowIncrease, [2, 3, 0, RACES]],
      [T.EffectBonusFeat, [36]],
      [T.EffectSkillIncrease, [5, 4, RACES]],
      [T.EffectBlasterDeflectionIncrease, [0, 5]],
      [T.EffectRegenerate, [1, 6000, 0, 0, P.Regeneration_Force_Points]],
    ]);
  });

  it('come with light, true seeing and freedom of movement', () => {
    expect(list(makeItem([{ name: P.Light }, { name: P.True_Seeing }, { name: P.Freedom_of_Movement }]), Slot.HEAD)).toEqual([
      [T.EffectVisualEffect, [5000]],
      [(T as any).EffectTrueSeeing, []],
      ...[6, 9, 10, 24].map((type) => [T.EffectImmunity, [type, RACES]]),
    ]);
  });

  it('leaves out an upgrade that is not installed', () => {
    expect(list(makeItem([{ name: P.AttackBonus, cost: 1, on: false }]), Slot.RIGHTHAND)).toEqual([]);
  });

  it("gives nothing from TSL's second weapon set", () => {
    const item = makeItem([{ name: P.Regeneration, cost: 1 }]);
    mockState.GameKey = GameEngineType.TSL;
    expect(list(item, Slot.RIGHTHAND2)).toEqual([]);
    expect(list(item, Slot.LEFTHAND2)).toEqual([]);
    expect(list(item, Slot.RIGHTHAND)).toHaveLength(1);
  });
});
