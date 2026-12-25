/**
 * The Dexterity bonus armour allows.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { ModuleItemProperty } from '@core/enums/module/ModuleItemProperty';
import { armourDexLimit } from '@engine/items/armourDexLimit';

const raise = (costValue: number, usable = true) =>
  ({ propertyName: ModuleItemProperty.DexBonusMax, costValue, isUseable: () => usable });

describe('armour Dexterity limit', () => {
  it('is the base item limit', () => {
    expect(armourDexLimit({ baseItem: { dexBonus: 3 }, properties: [] })).toBe(3);
  });

  it('is raised by every active property', () => {
    expect(armourDexLimit({ baseItem: { dexBonus: 1 }, properties: [raise(2), raise(1), raise(4, false)] })).toBe(4);
  });

  it('is absent for clothing without a limit and for no armour', () => {
    expect(armourDexLimit({ baseItem: { dexBonus: -1 }, properties: [raise(2)] })).toBeUndefined();
    expect(armourDexLimit(undefined)).toBeUndefined();
  });
});
