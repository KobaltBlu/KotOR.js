import { CombatActionType } from "@core/enums/combat/CombatActionType";
import { WeaponWield } from "@core/enums/combat/WeaponWield";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { ModuleCreatureArmorSlot } from "@core/enums/module/ModuleCreatureArmorSlot";
import { ModuleItemProperty } from "@core/enums/module/ModuleItemProperty";
import { CombatAttackData } from "@engine/combat/CombatAttackData";
import type { CombatRoundAction } from "@engine/combat/CombatRoundAction";
import { estimateDamage } from "@engine/combat/damageMitigation";
import { getDamageIncreaseBonusesByChannel } from "@engine/effects/effectBonuses";
import { createEquippedItemEffects } from "@engine/items/equippedItemEffects";
import type { Creature } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { GameState } from "@engine/runtime/GameState";

const MAIN = ModuleCreatureArmorSlot.RIGHTHAND;
const OFF = ModuleCreatureArmorSlot.LEFTHAND;

/** Attack bonus a ranged weapon has to beat to be picked at all. */
export const LOWEST_ATTACK_BONUS = -30;

/** Damage reduction only stops blows, never elemental damage. */
const IGNORES_REDUCTION = Infinity;

/** Damage channels 0-2 are bludgeoning, piercing and slashing. */
const FIRST_ELEMENTAL_CHANNEL = 3;

export function isMeleeWeapon(item: Item | undefined): boolean {
  return !!item?.baseItem?.weaponType && !item.baseItem.rangedWeapon;
}

export function isRangedWeapon(item: Item | undefined): boolean {
  return !!item?.baseItem?.weaponType && !!item.baseItem.rangedWeapon;
}

function isTwoHanded(item: Item): boolean {
  const wield = item.baseItem.weaponWield;
  return wield === WeaponWield.TWO_HANDED_SWORD
    || wield === WeaponWield.BLASTER_RIFLE
    || wield === WeaponWield.BLASTER_HEAVY;
}

/**
 * The hand a weapon goes in, or undefined when it can't be held along with
 * what is already in the hands.
 */
export function getWeaponHand(item: Item, wanted: number, main?: Item, off?: Item): number | undefined {
  const fits = (slot: number) => (item.baseItem.equipableSlots & slot) ? slot : undefined;
  if(!main) return off ? undefined : fits(MAIN);
  if(off || wanted !== OFF) return undefined;
  if(isTwoHanded(item) || isTwoHanded(main)) return undefined;
  if(!!item.baseItem.rangedWeapon !== !!main.baseItem.rangedWeapon) return undefined;
  return fits(OFF);
}

/** An off-hand weapon has to be no larger than the one holding it. */
export function isLightEnoughForOffHand(creature: Creature, item: Item): boolean {
  const difference = (item.baseItem.weaponSize | 0) - (creature.getAppearance?.()?.sizecategory ?? 3);
  return difference >= -2 && difference < 1;
}

/**
 * Work something out as if `creature` held `item` in `slot` and nothing in the
 * `emptied` slots. Its bonuses count while `measure` runs; nothing is changed.
 */
export function withTrialWeapon<T>(
  creature: Creature,
  item: Item,
  slot: number,
  emptied: number[],
  measure: () => T
): T {
  const equipment = creature.equipment;
  const { RIGHTHAND, LEFTHAND } = equipment;
  const effects = creature.effects;
  const possessor = item.possessor;
  const removed = [
    emptied.includes(MAIN) ? RIGHTHAND : undefined,
    emptied.includes(OFF) ? LEFTHAND : undefined,
  ].filter((held) => !!held);
  try{
    if(emptied.includes(MAIN)) equipment.RIGHTHAND = undefined;
    if(emptied.includes(OFF)) equipment.LEFTHAND = undefined;
    if(slot === OFF) equipment.LEFTHAND = item;
    else equipment.RIGHTHAND = item;
    item.possessor = creature;
    const granted = createEquippedItemEffects(item, slot);
    for(const effect of granted) effect.applied = true;
    creature.effects = (effects || [])
      .filter((effect) => !removed.includes(effect?.getCreator?.() as any))
      .concat(granted);
    return measure();
  }finally{
    equipment.RIGHTHAND = RIGHTHAND;
    equipment.LEFTHAND = LEFTHAND;
    creature.effects = effects;
    item.possessor = possessor;
  }
}

/**
 * Most damage a held melee weapon does to `target`, protections included. Of
 * the bonuses the weapon gives, only the elemental ones count. Bonuses the
 * creature has from elsewhere count in TSL only.
 */
export function getMeleeWeaponScore(creature: Creature, weapon: Item, offHand: boolean, target?: GameObject): number {
  const tsl = GameState.GameKey === GameEngineType.TSL;
  const sum = (channels: number[]) => channels.reduce((total, amount) => total + amount, 0);
  const options = { maximize: true, versus: target, weaponAttackType: offHand ? 2 : 1 };

  const harmless = (weapon.properties || []).some((property) =>
    property?.isUseable?.() && property.is(ModuleItemProperty.DamageNone));
  let damage = harmless ? 0 : (weapon.baseItem.numDice || 0) * (weapon.baseItem.dieToRoll || 0);
  damage += CombatAttackData.GetAbilityMod(creature.getSTR());
  damage += CombatAttackData.getCombatModeDamageBonus(creature);
  damage += new CombatAttackData().calculateWeaponSpecBonus(creature, weapon);
  if(tsl) damage += sum(getDamageIncreaseBonusesByChannel(creature, { ...options, tied: false }));
  damage = Math.max(1, damage);
  if(!target) return damage;

  damage = estimateDamage(target, damage, weapon.baseItem.damageFlags || 1);
  if((target as any).plot) return damage;

  const elemental = getDamageIncreaseBonusesByChannel(creature, { ...options, tied: true })
    .map((amount, channel) => channel < FIRST_ELEMENTAL_CHANNEL
      ? 0
      : (amount > 0 ? estimateDamage(target, amount, 1 << channel, IGNORES_REDUCTION) : amount));
  return damage + Math.min(tsl ? 108 : 36, sum(elemental));
}

/** To-hit bonus against `target` with the weapon now in the main hand. */
export function getRangedWeaponScore(creature: Creature, weapon: Item, target?: GameObject): number {
  return creature.combatRound.getAttackModifierVersus(
    creature,
    weapon,
    MAIN,
    { target, actionType: CombatActionType.ATTACK } as CombatRoundAction,
    false
  );
}
