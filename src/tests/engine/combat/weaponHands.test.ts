/**
 * Which hand a weapon goes to, and when the other hand is emptied.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { ModuleCreatureArmorSlot } from '@core/enums/module/ModuleCreatureArmorSlot';
import { WeaponWield } from '@core/enums/combat/WeaponWield';
import { planHandEquip } from '@engine/combat/weaponHands';

const MAIN = ModuleCreatureArmorSlot.RIGHTHAND;
const OFF = ModuleCreatureArmorSlot.LEFTHAND;

const weapon = (wield: WeaponWield, rangedWeapon: boolean): any => ({
  getWeaponWield: () => wield,
  baseItem: { rangedWeapon },
});
const sword = weapon(WeaponWield.ONE_HANDED_SWORD, false);
const otherSword = weapon(WeaponWield.ONE_HANDED_SWORD, false);
const doubleBlade = weapon(WeaponWield.TWO_HANDED_SWORD, false);
const pistol = weapon(WeaponWield.BLASTER_PISTOL, true);
const rifle = weapon(WeaponWield.BLASTER_RIFLE, true);

const to = (slot: number, clearOffHand = false) => ({ slot, clearOffHand });

describe('planHandEquip', () => {
  it('puts a weapon meant for the off hand in the main hand when both are empty', () => {
    expect(planHandEquip(undefined, undefined, sword, OFF)).toEqual(to(MAIN));
  });

  it('refuses a weapon while only the off hand is full', () => {
    expect(planHandEquip(undefined, sword, otherSword, MAIN)).toBeUndefined();
    expect(planHandEquip(undefined, sword, otherSword, OFF)).toBeUndefined();
  });

  it('pairs two one-handed weapons of the same kind', () => {
    expect(planHandEquip(sword, undefined, otherSword, OFF)).toEqual(to(OFF));
    expect(planHandEquip(sword, undefined, otherSword, MAIN)).toEqual(to(MAIN));
  });

  it('replaces the main weapon when the two cannot be paired', () => {
    expect(planHandEquip(sword, undefined, pistol, OFF)).toEqual(to(MAIN));
    expect(planHandEquip(doubleBlade, undefined, sword, OFF)).toEqual(to(MAIN));
    expect(planHandEquip(sword, undefined, doubleBlade, OFF)).toEqual(to(MAIN));
  });

  it('empties both hands for a two-handed weapon or one of the other kind', () => {
    expect(planHandEquip(sword, otherSword, doubleBlade, MAIN)).toEqual(to(MAIN, true));
    expect(planHandEquip(sword, otherSword, rifle, MAIN)).toEqual(to(MAIN, true));
    expect(planHandEquip(sword, otherSword, pistol, OFF)).toEqual(to(MAIN, true));
  });

  it('replaces only the hand asked for when the kinds match', () => {
    expect(planHandEquip(sword, otherSword, sword, OFF)).toEqual(to(OFF));
    expect(planHandEquip(sword, otherSword, sword, MAIN)).toEqual(to(MAIN));
  });
});
