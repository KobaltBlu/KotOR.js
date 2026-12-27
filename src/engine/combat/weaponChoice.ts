import { CombatActionType } from "@core/enums/combat/CombatActionType";
import { WeaponWield } from "@core/enums/combat/WeaponWield";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { ModuleCreatureArmorSlot } from "@core/enums/module/ModuleCreatureArmorSlot";
import { CombatAttackData, doesNoWeaponDamage } from "@engine/combat/CombatAttackData";
import type { CombatRoundAction } from "@engine/combat/CombatRoundAction";
import { estimateDamage } from "@engine/combat/damageMitigation";
import { getWeaponMaxDice } from "@engine/combat/difficultySettings";
import { getStrengthDamage } from "@engine/combat/tslAttackBonuses";
import { getDamageBonusParts, getDamageIncreaseBonusesByChannel, limitDamageBonus } from "@engine/effects/effectBonuses";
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
  const strength = CombatAttackData.GetAbilityMod(creature.getSTR());
  return getMostDamage(creature, weapon, offHand ? 2 : 1, strength, target);
}

/** Whether a weapon, or bare hands, can hurt `target` at all. Without a target it can. */
export function isWeaponEffective(creature: Creature, target: GameObject | undefined, offHand: boolean): boolean {
  if(!target) return true;
  if(target.plot) return false;
  const { RIGHTHAND, LEFTHAND } = creature.equipment;
  const weapon = (offHand && LEFTHAND) || RIGHTHAND;
  const strength = getStrengthDamage(
    creature, CombatAttackData.GetAbilityMod(creature.getSTR()), isRangedWeapon(weapon), offHand && weapon === LEFTHAND
  );
  return getMostDamage(creature, weapon, weapon ? (weapon === LEFTHAND ? 2 : 1) : 7, strength, target) > 0;
}

function getMostDamage(
  creature: Creature, weapon: Item | undefined, attackType: number, strength: number, target?: GameObject
): number {
  const tsl = GameState.GameKey === GameEngineType.TSL;
  const sum = (channels: number[]) => channels.reduce((total, amount) => total + amount, 0);
  const options = { maximize: true, versus: target, weaponAttackType: attackType };

  let damage = strength + CombatAttackData.getCombatModeDamageBonus(creature);
  if(weapon){
    if(!doesNoWeaponDamage(weapon)) damage += getWeaponMaxDice(weapon);
    damage += new CombatAttackData().calculateWeaponSpecBonus(creature, weapon);
  }else{
    damage += CombatAttackData.getUnarmedDamageDie(creature);
  }
  if(tsl) damage += sum(getDamageIncreaseBonusesByChannel(creature, { ...options, tied: false }));
  damage = Math.max(1, damage);
  if(!target) return damage;

  damage = estimateDamage(target, damage, weapon?.baseItem.damageFlags || 1);
  if((target as any).plot) return damage;

  const { increases, decreases } = getDamageBonusParts(creature, { ...options, tied: true });
  const elemental = increases.map((amount, channel) => channel < FIRST_ELEMENTAL_CHANNEL
    ? 0
    : estimateDamage(target, amount, 1 << channel, IGNORES_REDUCTION));
  return damage + limitDamageBonus(sum(elemental), sum(decreases.slice(FIRST_ELEMENTAL_CHANNEL)));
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
