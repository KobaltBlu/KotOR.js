import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { ModuleCreatureArmorSlot } from "@core/enums/module/ModuleCreatureArmorSlot";
import { ModuleItemCostTable } from "@core/enums/module/ModuleItemCostTable";
import { ModuleItemProperty } from "@core/enums/module/ModuleItemProperty";
import { WeaponWield } from "@core/enums/combat/WeaponWield";
import { GameState } from "@engine/runtime/GameState";
import type { GameEffect } from "@engine/effects/GameEffect";
import type { ItemProperty } from "@engine/items/ItemProperty";
import type { Item } from "@engine/module/Item";

/**
 * The effects a worn item puts on its wearer. Both games turn every passive
 * property into an effect that lasts as long as the item is equipped and
 * belongs to the item. Ability bonuses are read from the item itself, so they
 * are not repeated here.
 *
 * @file equippedItemEffects.ts
 */

/** Cost tables not named by a property itself. */
const COST_TABLE_BONUS = ModuleItemCostTable.Bonus;
const COST_TABLE_MELEE = ModuleItemCostTable.Melee;
const COST_TABLE_DAMAGE_SOAK = ModuleItemCostTable.DamageSoak;
const COST_TABLE_DAMAGE_RESIST = ModuleItemCostTable.DamageResist;
const COST_TABLE_FORCE_RESIST = ModuleItemCostTable.SpellResist;
const COST_TABLE_PENALTY_5 = 20;
const COST_TABLE_PENALTY_10 = ModuleItemCostTable.Negative_Modifiers;
const COST_TABLE_VULNERABILITY = ModuleItemCostTable.Damage_vulnerability;

/** Defense that counts against every kind of damage. */
const ANY_DAMAGE = 0x4007;

/** How often worn regeneration heals, in milliseconds. */
const REGENERATION_INTERVAL = 6000;

/** iprp_immunity row -> IMMUNITY_TYPE_* values it grants. */
const IMMUNITY_TYPES: number[][] = [
  [30], [29, 19], [1], [2], [3], [4], [28], [6], [31], [32],
];

/** IMMUNITY_TYPE_* values freedom of movement grants: paralysis, entangling, slowing and lost speed. */
const FREE_MOVEMENT_IMMUNITIES = [6, 9, 10, 24];

/** visualeffects row: the glow around whoever carries a light. */
const VISUAL_LIGHT = 5000;

/**
 * iprp_aligngrp row -> the good/evil code an effect is limited to. The games
 * never compare the neutral row with the target, so it counts against anyone.
 */
const ALIGNMENT_LIMIT = [0, 0, 2, 3];

/** Which attacks a hand slot's bonuses count for (0 = all of them). */
export function getSlotAttackType(slot: number): number {
  switch(slot){
    case ModuleCreatureArmorSlot.RIGHTHAND: return 1;
    case ModuleCreatureArmorSlot.LEFTHAND: return 2;
    case ModuleCreatureArmorSlot.CLAW1: return 3;
    case ModuleCreatureArmorSlot.CLAW2: return 4;
    case ModuleCreatureArmorSlot.CLAW3: return 5;
    case ModuleCreatureArmorSlot.ARMS: return 7;
    default: return 0;
  }
}

/** The number a cost table holds for a row, or 0 when it has none. */
export function getCostTableNumber(costTable: number, row: number, column: 'value' | 'amount' = 'value'): number {
  const name = GameState.SWRuleSet?.costTables?.[costTable]?.name;
  if(!name) return 0;
  const table = GameState.TwoDAManager?.datatables?.get(name.toLowerCase());
  const value = parseInt(table?.rows?.[row]?.[column], 10);
  return Number.isFinite(value) ? value : 0;
}

type Versus = { race: number; alignment: number };

function getVersus(property: ItemProperty, raceCount: number): Versus {
  switch(property.propertyName){
    case ModuleItemProperty.EnhancementAlignmentGroup:
    case ModuleItemProperty.DamageAlignmentGroup:
    case ModuleItemProperty.AttackBonusAlignmentGroup:
    case ModuleItemProperty.ArmorAlignmentGroup:
      return { race: raceCount, alignment: ALIGNMENT_LIMIT[property.subType] ?? 0 };
    case ModuleItemProperty.EnhancementRacialGroup:
    case ModuleItemProperty.DamageRacialGroup:
    case ModuleItemProperty.AttackBonusRacialGroup:
    case ModuleItemProperty.ArmorRacialGroup:
      return { race: property.subType, alignment: 0 };
    default:
      return { race: raceCount, alignment: 0 };
  }
}

/**
 * Build the effects for one property. `attackType` limits weapon bonuses to
 * the hand the item is in.
 */
function createPropertyEffects(item: Item, property: ItemProperty, attackType: number): GameEffect[] {
  const factory = GameState.GameEffectFactory;
  const raceCount = GameState.SWRuleSet?.racialTypeCount ?? 0;
  const { subType, costValue } = property;
  const versus = getVersus(property, raceCount);

  const attack = (amount: number): GameEffect[] => {
    if(!amount) return [];
    const effect = amount > 0 ? new factory.EffectAttackIncrease() : new factory.EffectAttackDecrease();
    effect.setInt(0, Math.abs(amount));
    effect.setInt(1, attackType);
    effect.setInt(2, versus.race);
    effect.setInt(4, versus.alignment);
    return [effect];
  };
  const damage = (code: number, damageFlags: number, decrease = false): GameEffect[] => {
    if(!code) return [];
    const effect = decrease ? new factory.EffectDamageDecrease() : new factory.EffectDamageIncrease();
    effect.setInt(0, code);
    effect.setInt(1, damageFlags);
    effect.setInt(2, versus.race);
    effect.setInt(4, versus.alignment);
    effect.setInt(5, attackType);
    return [effect];
  };
  const defense = (amount: number, kind: number, damageLimit = ANY_DAMAGE): GameEffect[] => {
    if(!amount) return [];
    const effect = amount > 0 ? new factory.EffectACIncrease() : new factory.EffectACDecrease();
    effect.setInt(0, kind);
    effect.setInt(1, Math.abs(amount));
    effect.setInt(2, versus.race);
    effect.setInt(4, versus.alignment);
    effect.setInt(5, damageLimit);
    return [effect];
  };
  const savingThrow = (amount: number, kind: number): GameEffect[] => {
    if(!amount) return [];
    const effect = amount > 0 ? new factory.EffectSavingThrowIncrease() : new factory.EffectSavingThrowDecrease();
    effect.setInt(0, Math.abs(amount));
    effect.setInt(1, kind >= 1 && kind <= 3 ? kind : 0);
    effect.setInt(2, 0);
    effect.setInt(3, raceCount);
    return [effect];
  };
  const simple = <T extends GameEffect>(effect: T, ...ints: number[]): GameEffect[] => {
    ints.forEach((value, i) => effect.setInt(i, value));
    return [effect];
  };

  switch(property.propertyName){
    case ModuleItemProperty.Armor:
    case ModuleItemProperty.ArmorAlignmentGroup:
    case ModuleItemProperty.ArmorRacialGroup:
      return defense(getCostTableNumber(COST_TABLE_BONUS, costValue), item.baseItem?.acEnchant || 0);
    case ModuleItemProperty.ArmorDamageType:
      return defense(getCostTableNumber(COST_TABLE_BONUS, costValue), item.baseItem?.acEnchant || 0, subType);
    case ModuleItemProperty.DecreaseAC:
      return defense(getCostTableNumber(COST_TABLE_PENALTY_5, costValue), subType);
    case ModuleItemProperty.Enhancement:
    case ModuleItemProperty.EnhancementAlignmentGroup:
    case ModuleItemProperty.EnhancementRacialGroup: {
      const bonus = getCostTableNumber(COST_TABLE_MELEE, costValue);
      return [...attack(bonus), ...damage(bonus, item.getDamageFlags())];
    }
    case ModuleItemProperty.AttackBonus:
    case ModuleItemProperty.AttackBonusAlignmentGroup:
    case ModuleItemProperty.AttackBonusRacialGroup:
      return attack(getCostTableNumber(COST_TABLE_MELEE, costValue));
    case ModuleItemProperty.AttackPenalty:
      return attack(getCostTableNumber(COST_TABLE_PENALTY_5, costValue));
    case ModuleItemProperty.Damage:
      return damage(costValue, 1 << subType);
    case ModuleItemProperty.DamageAlignmentGroup:
    case ModuleItemProperty.DamageRacialGroup:
      return damage(costValue, 1 << property.param1Value);
    case ModuleItemProperty.DamagePenalty:
      return damage(Math.abs(getCostTableNumber(COST_TABLE_PENALTY_5, costValue)), item.getDamageFlags(), true);

    case ModuleItemProperty.BonusFeats:
      return simple(new factory.EffectBonusFeat(), subType);
    case ModuleItemProperty.Skill:
      return costValue ? simple(new factory.EffectSkillIncrease(), subType, costValue, raceCount) : [];
    case ModuleItemProperty.DecreasedSkill: {
      const penalty = Math.abs(getCostTableNumber(COST_TABLE_PENALTY_10, costValue));
      return penalty ? simple(new factory.EffectSkillDecrease(), subType, penalty, raceCount) : [];
    }
    case ModuleItemProperty.Blaster_Bolt_Deflect_Increase:
      return costValue ? simple(new factory.EffectBlasterDeflectionIncrease(), subType, costValue) : [];
    case ModuleItemProperty.Blaster_Bolt_Defect_Decrease:
      return costValue ? simple(new factory.EffectBlasterDeflectionDecrease(), subType, costValue) : [];

    case ModuleItemProperty.DamageImmunity: {
      const percent = getCostTableNumber(property.costTable, costValue);
      return percent ? simple(new factory.EffectDamageImmunityIncrease(), 1 << subType, percent) : [];
    }
    case ModuleItemProperty.Damage_Vulnerability: {
      const percent = getCostTableNumber(COST_TABLE_VULNERABILITY, costValue);
      return percent ? simple(new factory.EffectDamageImmunityDecrease(), 1 << subType, percent) : [];
    }
    case ModuleItemProperty.DamageReduced: {
      const amount = getCostTableNumber(COST_TABLE_DAMAGE_SOAK, costValue, 'amount');
      return amount ? simple(new factory.EffectDamageReduction(), amount, subType + 1) : [];
    }
    case ModuleItemProperty.DamageResist: {
      const amount = getCostTableNumber(COST_TABLE_DAMAGE_RESIST, costValue, 'amount');
      return amount ? simple(new factory.EffectDamageResistance(), 1 << subType, amount) : [];
    }
    case ModuleItemProperty.Immunity:
      return (IMMUNITY_TYPES[subType] ?? []).flatMap((type) => simple(new factory.EffectImmunity(), type, raceCount));
    case ModuleItemProperty.Freedom_of_Movement:
      return FREE_MOVEMENT_IMMUNITIES.flatMap((type) => simple(new factory.EffectImmunity(), type, raceCount));
    case ModuleItemProperty.True_Seeing:
      return [new factory.EffectTrueSeeing()];
    case ModuleItemProperty.Light:
      return simple(new factory.EffectVisualEffect(), VISUAL_LIGHT);
    case ModuleItemProperty.Special_Walk:
      return [new factory.EffectLimitMovementSpeed()];
    case ModuleItemProperty.ImprovedMagicResist: {
      const amount = getCostTableNumber(COST_TABLE_FORCE_RESIST, costValue);
      return amount ? simple(new factory.EffectForceResistanceIncrease(), amount) : [];
    }
    case ModuleItemProperty.ImprovedSavingThrows:
    case ModuleItemProperty.ImprovedSavingThrowsSpecific:
      return savingThrow(getCostTableNumber(COST_TABLE_BONUS, costValue), subType);
    case ModuleItemProperty.ReducedSavingThrows:
    case ModuleItemProperty.ReducedSpecificSavingThrow:
      return savingThrow(getCostTableNumber(COST_TABLE_PENALTY_5, costValue), subType);

    case ModuleItemProperty.Regeneration:
    case ModuleItemProperty.Regeneration_Force_Points: {
      if(!costValue) return [];
      const effect = new factory.EffectRegenerate();
      effect.setInt(0, costValue);
      effect.setInt(1, REGENERATION_INTERVAL);
      effect.setInt(4, property.propertyName);
      return [effect];
    }
  }
  return [];
}

/** Bonuses that only count for attacks made with the item's own hand. */
const WEAPON_BONUSES = new Set<number>([
  ModuleItemProperty.Enhancement, ModuleItemProperty.EnhancementAlignmentGroup, ModuleItemProperty.EnhancementRacialGroup,
  ModuleItemProperty.AttackBonus, ModuleItemProperty.AttackBonusAlignmentGroup, ModuleItemProperty.AttackBonusRacialGroup,
  ModuleItemProperty.AttackPenalty, ModuleItemProperty.Damage, ModuleItemProperty.DamageAlignmentGroup,
  ModuleItemProperty.DamageRacialGroup, ModuleItemProperty.DamagePenalty,
]);

/** TSL's second weapon set is carried, not wielded: it gives nothing until it is swapped in. */
export function isCarriedWeaponSlot(slot: number): boolean {
  return GameState.GameKey === GameEngineType.TSL
    && (slot === ModuleCreatureArmorSlot.RIGHTHAND2 || slot === ModuleCreatureArmorSlot.LEFTHAND2);
}

/**
 * Every effect an item gives while it is worn in `slot`. The effects belong to
 * the item, so taking it off removes them, and saves leave them out: loading
 * the worn item makes them again.
 */
export function createEquippedItemEffects(item: Item, slot: number): GameEffect[] {
  if(isCarriedWeaponSlot(slot)) return [];
  const attackType = getSlotAttackType(slot);
  // A double-bladed weapon also counts for the attacks of the other hand.
  const bothHands = attackType === 1 && item.getWeaponWield() === WeaponWield.TWO_HANDED_SWORD;
  const effects: GameEffect[] = [];
  for(const property of item.properties){
    if(!property.isUseable()) continue;
    effects.push(...createPropertyEffects(item, property, attackType));
    if(bothHands && WEAPON_BONUSES.has(property.propertyName)){
      effects.push(...createPropertyEffects(item, property, 2));
    }
  }
  for(const effect of effects){
    effect.setCreator(item);
    effect.setDurationType(GameEffectDurationType.EQUIPPED);
  }
  return effects;
}
