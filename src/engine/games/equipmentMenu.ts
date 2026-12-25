import { ModuleCreatureArmorSlot } from "@core/enums/module/ModuleCreatureArmorSlot";
import { WeaponSize } from "@core/enums/combat/WeaponSize";
import { WeaponWield } from "@core/enums/combat/WeaponWield";
import { getAttackEffectBonus, getDamageIncreaseBonus } from "@engine/effects/effectBonuses";
import type { Creature } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";
import { canCreatureEquipItem } from "@engine/menu/actionMenuUsable";
import { guiTextPalette, type GUIRGB } from "@engine/gui/guiTextPalette";

/** GUIInGameEquipSlotInfo — empty icon stem + TLK slot names (human/droid). */
export interface EquipSlotInfo {
  icon: string;
  humanStrRef: number;
  droidStrRef: number;
}

/** Race id for droids (GetIcon race == 5). */
export const RACE_DROID = 5;
/** Race id for humans (InventoryManager / droidOrHuman). */
export const RACE_HUMAN = 6;

/** TLK: Select an item to equip (LBL_SELECTTITLE). */
export const STR_SELECT_TITLE = 38154;
/** TLK: Back */
export const STR_BACK = 1582;
/** TLK: Cancel */
export const STR_CANCEL = 1581;
/** TLK: Equip */
export const STR_EQUIP = 31387;
/** TLK: You cannot equip this item (missing prerequisites, canUse == 2). */
export const STR_CANT_EQUIP = 38450;
/** TLK: Weapon style conflict (canUse == 3). */
export const STR_WEAPON_CONFLICT = 42271;
/** TLK: Offhand blocked by large weapon. */
export const STR_OFFHAND_BLOCKED = 42344;
/** TLK: Nothing available for this slot. */
export const STR_NOTHING_AVAILABLE = 42345;
/** TLK: no equipping while wearing an enviro-suit (areas with restricted equipment). */
export const STR_EQUIP_RESTRICTED = 42346;
/** TLK: armour cannot be changed during combat. */
export const STR_ARMOR_IN_COMBAT = 1506;
/** Tutorial window shown when picking a slot to fill. */
export const TUTORIAL_EQUIP_SLOT = 11;

/**
 * slotInfo table, keyed by EquipmentSlots bitmask.
 * Icon stem is formatted as `i` + (`d` if droid) + stem.
 */
export const EQUIP_SLOT_INFO: Partial<Record<ModuleCreatureArmorSlot, EquipSlotInfo>> = {
  [ModuleCreatureArmorSlot.LEFTHAND]:     { icon: 'weap_l',     humanStrRef: 31378, droidStrRef: 31378 },
  [ModuleCreatureArmorSlot.RIGHTHAND]:    { icon: 'weap_r',     humanStrRef: 31379, droidStrRef: 31379 },
  [ModuleCreatureArmorSlot.HEAD]:         { icon: 'head',       humanStrRef: 31375, droidStrRef: 41810 },
  [ModuleCreatureArmorSlot.LEFTARMBAND]:  { icon: 'forearm_l',  humanStrRef: 31376, droidStrRef: 41814 },
  [ModuleCreatureArmorSlot.RIGHTARMBAND]: { icon: 'forearm_r',  humanStrRef: 31377, droidStrRef: 41814 },
  [ModuleCreatureArmorSlot.ARMOR]:        { icon: 'armor',      humanStrRef: 31380, droidStrRef: 41813 },
  [ModuleCreatureArmorSlot.ARMS]:         { icon: 'hands',      humanStrRef: 31383, droidStrRef: 41811 },
  [ModuleCreatureArmorSlot.IMPLANT]:      { icon: 'implant',    humanStrRef: 31388, droidStrRef: 41811 },
  [ModuleCreatureArmorSlot.BELT]:         { icon: 'belt',       humanStrRef: 31382, droidStrRef: 41812 },
  // TSL secondary weapon configs reuse primary empty icons
  [ModuleCreatureArmorSlot.LEFTHAND2]:    { icon: 'weap_l',     humanStrRef: 31378, droidStrRef: 31378 },
  [ModuleCreatureArmorSlot.RIGHTHAND2]:   { icon: 'weap_r',     humanStrRef: 31379, droidStrRef: 31379 },
};

export function getEmptySlotIcon(slot: ModuleCreatureArmorSlot, race: number): string {
  const info = EQUIP_SLOT_INFO[slot];
  const stem = info?.icon ?? 'armor';
  const racePrefix = race === RACE_DROID ? 'd' : '';
  return `i${racePrefix}${stem}`;
}

export function getSlotNameStrRef(slot: ModuleCreatureArmorSlot, race: number): number {
  const info = EQUIP_SLOT_INFO[slot];
  if(!info) return 0;
  return race === RACE_DROID ? info.droidStrRef : info.humanStrRef;
}

export function formatAttackBonus(bonus: number): string {
  return bonus > 0 ? `+${bonus}` : String(bonus);
}

export function formatDamageRange(min: number, max: number): string {
  if(min <= 0 && max <= 0) return '';
  return `${min}-${max}`;
}

/** The equip button and stat labels' standard text colour (KotOR blue, TSL teal). */
export function equipStandardColor(): GUIRGB {
  return guiTextPalette().standard;
}
/** colorGreen when a stat beats baseline. */
export const EQUIP_COLOR_GREEN = { r: 0, g: 1, b: 0 };

export function isTwoHandedWeapon(item?: Item): boolean {
  if(!item?.baseItem) return false;
  return item.getWeaponWield() === WeaponWield.TWO_HANDED_SWORD;
}

export function isLargeWeapon(item?: Item): boolean {
  if(!item?.baseItem) return false;
  return item.baseItem.weaponSize === WeaponSize.LARGE;
}

/**
 * Equip-screen attack bonus for a hand (BAB + ability mod + weapon AB + effects).
 * Mirrors the combat touch-attack formula in Creature.
 */
export function getEquipScreenAttackBonus(creature: Creature, weapon: Item | undefined, offHand: boolean): number {
  const ranged = !!weapon?.isRangedWeapon?.();
  const ability = Math.floor(((ranged ? creature.getDEX() : creature.getSTR()) - 10) / 2);
  // The off hand keeps the full ability bonus here, as the melee attack bonus
  // does for an off-hand attack.
  const attackType = weapon ? (offHand ? 2 : 1) : 7;
  return creature.getBaseAttackBonus() + ability + (weapon?.getAttackBonus?.() || 0) + getAttackEffectBonus(creature, { attackType });
}

/**
 * Min/max damage for equip-screen labels: base dice plus the damage bonuses
 * that count for the hand the weapon is in.
 */
export function getEquipScreenDamageRange(creature: Creature, weapon: Item | undefined, offHand = false): { min: number; max: number } {
  if(!weapon?.baseItem?.numDice){
    return { min: 0, max: 0 };
  }
  const numDice = weapon.baseItem.numDice;
  const die = weapon.baseItem.dieToRoll || 4;
  const weaponAttackType = offHand ? 2 : 1;
  return {
    min: Math.max(1, numDice + getDamageIncreaseBonus(creature, { weaponAttackType, minimize: true })),
    max: Math.max(1, numDice * die + getDamageIncreaseBonus(creature, { weaponAttackType, maximize: true })),
  };
}

export function getOffHandSlotForMain(mainSlot: ModuleCreatureArmorSlot): ModuleCreatureArmorSlot | null {
  if(mainSlot === ModuleCreatureArmorSlot.RIGHTHAND) return ModuleCreatureArmorSlot.LEFTHAND;
  if(mainSlot === ModuleCreatureArmorSlot.RIGHTHAND2) return ModuleCreatureArmorSlot.LEFTHAND2;
  return null;
}

export function isMainHandSlot(slot: ModuleCreatureArmorSlot): boolean {
  return slot === ModuleCreatureArmorSlot.RIGHTHAND || slot === ModuleCreatureArmorSlot.RIGHTHAND2;
}

export function isOffHandSlot(slot: ModuleCreatureArmorSlot): boolean {
  return slot === ModuleCreatureArmorSlot.LEFTHAND || slot === ModuleCreatureArmorSlot.LEFTHAND2;
}

/**
 * Equip-list canUse code for a candidate item in a slot.
 * 1 = ok, 2 = creature can't equip it (proficiency / use limits),
 * 3 = weapon style conflict (dual-wield mismatch).
 */
export function getItemEquipCanUse(
  item: Item,
  slot: ModuleCreatureArmorSlot,
  mainWeapon: Item | undefined,
  offWeapon: Item | undefined,
  creature?: Creature,
): number {
  if (creature && !canCreatureEquipItem(creature, item)) {
    return 2;
  }
  if (isMainHandSlot(slot) && offWeapon) {
    const a = item.getWeaponWield();
    const b = offWeapon.getWeaponWield();
    if (
      a !== b ||
      (a !== WeaponWield.ONE_HANDED_SWORD && a !== WeaponWield.BLASTER_PISTOL)
    ) {
      if (item.baseItem?.weaponSize !== WeaponSize.LARGE) {
        return 3;
      }
    }
  }
  if (isOffHandSlot(slot) && mainWeapon) {
    const a = mainWeapon.getWeaponWield();
    const b = item.getWeaponWield();
    if (
      a !== b ||
      (a !== WeaponWield.ONE_HANDED_SWORD && a !== WeaponWield.BLASTER_PISTOL)
    ) {
      return 3;
    }
  }
  return 1;
}

/** Paired main-hand for an off-hand slot (or undefined when not off-hand). */
export function getMainWeaponForOffHandSlot(
  slot: ModuleCreatureArmorSlot,
  getItemInSlot: (slot: ModuleCreatureArmorSlot) => Item | undefined,
): Item | undefined {
  if (!isOffHandSlot(slot)) return undefined;
  return getItemInSlot(
    slot === ModuleCreatureArmorSlot.LEFTHAND2
      ? ModuleCreatureArmorSlot.RIGHTHAND2
      : ModuleCreatureArmorSlot.RIGHTHAND,
  );
}

/** Paired off-hand for a main-hand slot (or undefined when not main-hand). */
export function getOffWeaponForMainHandSlot(
  slot: ModuleCreatureArmorSlot,
  getItemInSlot: (slot: ModuleCreatureArmorSlot) => Item | undefined,
): Item | undefined {
  if (!isMainHandSlot(slot)) return undefined;
  const off = getOffHandSlotForMain(slot);
  return off ? getItemInSlot(off) : undefined;
}
