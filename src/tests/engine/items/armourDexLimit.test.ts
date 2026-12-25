/**
 * The Dexterity bonus armour allows.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { ModuleItemProperty } from '@core/enums/module/ModuleItemProperty';
import { SWBaseItem } from '@engine/rules/SWBaseItem';
import { armourDexLimit, describedDexLimit } from '@engine/items/armourDexLimit';

const raise = (costValue: number, usable = true) =>
  ({ propertyName: ModuleItemProperty.DexBonusMax, costValue, isUseable: () => usable });
const base = (dexbonus: string, baseac: string, modeltype = '1') =>
  SWBaseItem.From2DA({ __index: 1, dexbonus, baseac, modeltype });

describe('armour Dexterity limit', () => {
  it('comes from the base item table', () => {
    expect(armourDexLimit({ baseItem: base('3', '6') })).toBe(3);
    expect(armourDexLimit({ baseItem: base('0', '9') })).toBe(0);
  });

  it('is raised by every active property', () => {
    expect(armourDexLimit({ baseItem: base('1', '8'), properties: [raise(2), raise(1), raise(4, false)] })).toBe(4);
  });

  it('does not apply to robes, clothes, droid plating or no armour', () => {
    expect(armourDexLimit({ baseItem: base('8', '0') })).toBeUndefined();
    expect(armourDexLimit({ baseItem: base('-1', '0') })).toBeUndefined();
    expect(armourDexLimit({ baseItem: base('1', '4', '0') })).toBeUndefined();
    expect(armourDexLimit(undefined)).toBeUndefined();
  });

  it('is still listed in the description of a robe', () => {
    expect(describedDexLimit({ baseItem: base('8', '0') })).toBe(8);
    expect(describedDexLimit({ baseItem: base('-1', '0') })).toBeUndefined();
  });
});
