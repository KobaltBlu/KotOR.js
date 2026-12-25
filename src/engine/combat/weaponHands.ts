import { ModuleCreatureArmorSlot } from "@core/enums/module/ModuleCreatureArmorSlot";
import { WeaponWield } from "@core/enums/combat/WeaponWield";
import type { Item } from "@engine/module/Item";

/**
 * Which hand a weapon ends up in, and what has to be put away first.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file weaponHands.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export type HandEquipPlan = {
  slot: ModuleCreatureArmorSlot.RIGHTHAND | ModuleCreatureArmorSlot.LEFTHAND;
  /** The off-hand weapon goes back to the inventory first. */
  clearOffHand: boolean;
};

export function isHandSlot(slot: number): boolean {
  return slot === ModuleCreatureArmorSlot.RIGHTHAND || slot === ModuleCreatureArmorSlot.LEFTHAND;
}

/** Needs both hands: double-bladed and two-handed melee weapons, rifles and heavy weapons. */
export function isTwoHandedWeapon(item: Item): boolean {
  const wield = item.getWeaponWield();
  return (
    wield === WeaponWield.TWO_HANDED_SWORD ||
    wield === WeaponWield.BLASTER_RIFLE ||
    wield === WeaponWield.BLASTER_HEAVY
  );
}

export function isOneHandedWeapon(item: Item): boolean {
  const wield = item.getWeaponWield();
  return (
    wield === WeaponWield.STUN_BATON ||
    wield === WeaponWield.ONE_HANDED_SWORD ||
    wield === WeaponWield.BLASTER_PISTOL
  );
}

/**
 * Both games decide the hand from what is already held:
 * - Empty hands: always the main hand.
 * - Main hand only: a two-handed weapon replaces it. A weapon of the same kind
 *   (both ranged or both melee) may go in the off hand when the held weapon is
 *   one-handed. Anything else replaces the main weapon.
 * - Both hands: a two-handed weapon, or one of the other kind, empties both.
 *   Otherwise it replaces the weapon in the hand asked for.
 * - Off hand only: refused.
 *
 * @returns undefined when the weapon is refused.
 */
export function planHandEquip(
  mainHand: Item | undefined,
  offHand: Item | undefined,
  item: Item,
  slot: ModuleCreatureArmorSlot.RIGHTHAND | ModuleCreatureArmorSlot.LEFTHAND
): HandEquipPlan | undefined {
  const main: HandEquipPlan = { slot: ModuleCreatureArmorSlot.RIGHTHAND, clearOffHand: false };
  if(!mainHand){
    return offHand ? undefined : main;
  }

  const sameKind = !!mainHand.baseItem?.rangedWeapon === !!item.baseItem?.rangedWeapon;
  if(offHand){
    if(isTwoHandedWeapon(item) || !sameKind){
      return { ...main, clearOffHand: true };
    }
    return { slot, clearOffHand: false };
  }

  if(!isTwoHandedWeapon(item) && sameKind && isOneHandedWeapon(mainHand)){
    return { slot, clearOffHand: false };
  }
  return main;
}
