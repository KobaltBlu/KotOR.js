import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import type { GameEffect } from "@engine/effects/GameEffect";
import { hasImmunityType } from "@engine/effects/hasteSlow";
import { isCreature } from "@engine/module/guards/isCreature";

/** Immunity types that stop one kind of decrease each. */
export const DecreaseImmunity = {
  Ability: 19,
  Attack: 20,
  Damage: 21,
  DamageImmunity: 22,
  Defense: 23,
  MovementSpeed: 24,
  SavingThrow: 25,
  ForceResistance: 26,
  Skill: 27,
} as const;

/** Whether the target's immunity stops a decrease. Nobody is told. */
export function isDecreaseImmune(effect: GameEffect, immunityType: number): boolean {
  const target = effect.object;
  if(!isCreature(target)) return false;
  const creator = effect.getCreator?.();
  return hasImmunityType(target, immunityType, isCreature(creator) ? creator : undefined);
}

/** Creatures that can't be hurt, or are immune to a kind of decrease, shrug it off. */
export function refusesDecrease(effect: GameEffect, immunityType: number): boolean {
  if(!isCreature(effect.object)) return false;
  return !!effect.object.plot || isDecreaseImmune(effect, immunityType);
}

/**
 * Ability changes reach only creatures that are up. What a creature wears or
 * was born with, and what a save brings back, stays with it when it falls.
 */
export function canTakeAbilityChange(effect: GameEffect): boolean {
  const target = effect.object;
  if(!isCreature(target)) return false;
  const lasting = effect.getDurationType() === GameEffectDurationType.EQUIPPED ||
    effect.getDurationType() === GameEffectDurationType.INNATE;
  if(lasting || target.effects?.includes(effect)) return true;
  return !target.isDead?.() && !target.getDeadTemp?.();
}
