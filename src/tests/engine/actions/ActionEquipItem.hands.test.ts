/**
 * ActionEquipItem empties and picks hands before it equips a weapon.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: () => true }));
jest.mock('@engine/module/guards/isItem', () => ({ isItem: (o: unknown) => !!o }));
jest.mock('@engine/menu/actionMenuUsable', () => ({ canCreatureEquipItem: () => true }));

import { ActionEquipItem } from '@engine/actions/ActionEquipItem';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { ModuleCreatureArmorSlot } from '@core/enums/module/ModuleCreatureArmorSlot';
import { WeaponWield } from '@core/enums/combat/WeaponWield';

const MAIN = ModuleCreatureArmorSlot.RIGHTHAND;
const OFF = ModuleCreatureArmorSlot.LEFTHAND;
const weapon = (wield: WeaponWield, rangedWeapon: boolean, equipableSlots = MAIN | OFF): any => ({
  getWeaponWield: () => wield,
  baseItem: { rangedWeapon, equipableSlots },
});

let owner: any;
function run(item: any, slot: number){
  const action = new ActionEquipItem();
  action.owner = owner;
  action.getParameter = ((i: number) => [item, slot, 0][i]) as any;
  return action.update(0);
}

describe('ActionEquipItem with weapons', () => {
  beforeEach(() => {
    owner = {
      equipment: {} as any,
      equipItem: jest.fn(),
      unequipSlot: jest.fn(),
      playDrawAnimation: jest.fn(),
    };
  });

  it('puts the off-hand sword away for a rifle', () => {
    owner.equipment.RIGHTHAND = weapon(WeaponWield.ONE_HANDED_SWORD, false);
    owner.equipment.LEFTHAND = weapon(WeaponWield.ONE_HANDED_SWORD, false);
    const rifle = weapon(WeaponWield.BLASTER_RIFLE, true, MAIN);
    expect(run(rifle, MAIN)).toBe(ActionStatus.COMPLETE);
    expect(owner.unequipSlot).toHaveBeenCalledWith(OFF, false);
    expect(owner.equipItem).toHaveBeenCalledWith(MAIN, rifle);
  });

  it('turns both lightsabers off, with their sound, before they are put away', () => {
    const saber = () => ({ ...weapon(WeaponWield.ONE_HANDED_SWORD, false), setPowered: jest.fn() });
    const main = saber();
    const off = saber();
    owner.equipment = { RIGHTHAND: main, LEFTHAND: off };
    owner.GetItemInSlot = (slot: number) => slot === MAIN ? main : off;
    run(weapon(WeaponWield.BLASTER_RIFLE, true, MAIN), MAIN);
    expect(main.setPowered).toHaveBeenCalledWith(false, true);
    expect(off.setPowered).toHaveBeenCalledWith(false, true);
    expect(off.setPowered.mock.invocationCallOrder[0]).toBeLessThan(owner.unequipSlot.mock.invocationCallOrder[0]);
  });

  it('goes by the same rules for the second weapon set', () => {
    const { RIGHTHAND2, LEFTHAND2 } = ModuleCreatureArmorSlot;
    const sword = weapon(WeaponWield.ONE_HANDED_SWORD, false);
    run(sword, LEFTHAND2);
    expect(owner.equipItem).toHaveBeenLastCalledWith(RIGHTHAND2, sword);
    owner.equipment.RIGHTHAND2 = weapon(WeaponWield.ONE_HANDED_SWORD, false);
    run(sword, LEFTHAND2);
    expect(owner.equipItem).toHaveBeenLastCalledWith(LEFTHAND2, sword);
    owner.equipment.LEFTHAND2 = sword;
    const rifle = weapon(WeaponWield.BLASTER_RIFLE, true, MAIN);
    run(rifle, LEFTHAND2);
    expect(owner.unequipSlot).toHaveBeenCalledWith(LEFTHAND2, false);
    expect(owner.equipItem).toHaveBeenLastCalledWith(RIGHTHAND2, rifle);
  });

  it('sends an off-hand order to the empty main hand', () => {
    const sword = weapon(WeaponWield.ONE_HANDED_SWORD, false);
    run(sword, OFF);
    expect(owner.equipItem).toHaveBeenCalledWith(MAIN, sword);
    expect(owner.unequipSlot).not.toHaveBeenCalled();
  });

  it('fails when the item cannot go in the hand it ends up in', () => {
    const notForMain = weapon(WeaponWield.ONE_HANDED_SWORD, false, OFF);
    expect(run(notForMain, OFF)).toBe(ActionStatus.FAILED);
    expect(owner.equipItem).not.toHaveBeenCalled();
  });
});
