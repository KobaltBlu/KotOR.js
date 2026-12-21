/**
 * A power the creature carries as an item is used from that item.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { findItemForPower } from '@engine/combat/item-for-power';
import { ModuleItemProperty } from '@core/enums/module/ModuleItemProperty';

const FRAG = 87;

function prop(subType: number, extra: Partial<{ useable: number; upgradeType: number }> = {}): any {
  return {
    subType,
    useable: extra.useable ?? 1,
    upgradeType: extra.upgradeType ?? 255,
    is: (name: number) => name === ModuleItemProperty.CastSpell,
  };
}

function item(properties: any[], extra: Partial<{ equipableSlots: number; upgrades: number; charges: number }> = {}): any {
  return {
    properties,
    upgrades: extra.upgrades ?? 0,
    charges: extra.charges ?? 0,
    baseItem: { equipableSlots: extra.equipableSlots ?? 0 },
  };
}

function creature(backpack: any[], equipment: Record<string, any> = {}): any {
  return { equipment, getInventory: () => backpack };
}

describe('findItemForPower', () => {
  it('finds a frag grenade in the backpack', () => {
    const grenade = item([prop(FRAG)]);
    expect(findItemForPower(creature([item([prop(1)]), grenade]), FRAG)).toEqual({ item: grenade, propertyIndex: 0 });
  });

  it('prefers an equipped item over the backpack', () => {
    const belt = item([prop(5), prop(FRAG)]);
    const grenade = item([prop(FRAG)]);
    expect(findItemForPower(creature([grenade], { BELT: belt }), FRAG)).toEqual({ item: belt, propertyIndex: 1 });
  });

  it('skips backpack items that can be equipped', () => {
    expect(findItemForPower(creature([item([prop(FRAG)], { equipableSlots: 0x30 })]), FRAG)).toBeUndefined();
  });

  it('needs the property usable, or charges for a backpack item', () => {
    expect(findItemForPower(creature([item([prop(FRAG, { useable: 0 })])]), FRAG)).toBeUndefined();
    const charged = item([prop(FRAG, { useable: 0 })], { charges: 2 });
    expect(findItemForPower(creature([charged]), FRAG)?.item).toBe(charged);
    expect(findItemForPower(creature([], { RIGHTHAND: charged }), FRAG)).toBeUndefined();
  });

  it('needs the property upgrade installed', () => {
    const locked = item([prop(FRAG, { upgradeType: 2 })]);
    expect(findItemForPower(creature([locked]), FRAG)).toBeUndefined();
    locked.upgrades = 1 << 2;
    expect(findItemForPower(creature([locked]), FRAG)?.item).toBe(locked);
  });

  it('finds nothing when no item casts the power', () => {
    expect(findItemForPower(creature([item([prop(1)])]), FRAG)).toBeUndefined();
  });
});
