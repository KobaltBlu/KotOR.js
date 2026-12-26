import { GameEffectType } from "@core/enums/effects/GameEffectType";
import type { GameEffect } from "@engine/effects/GameEffect";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { damageWord, sendFeedbackToBoth, type LogValue } from "@engine/combat/combatLog";

/**
 * -shaped damage mitigation (onApply / GetDamageRoll):
 * Immunity → Resistance → Reduction.
 * Resistance int[0]=flags, int[1]=amount, int[2]=limit (0=infinite).
 * Reduction int[0]=amount, int[1]=bypass power, int[2]=limit.
 * Immunity Increase int[0]=flags, int[1]=percent.
 */

const CHANNEL_COUNT = 15;

/** Messages about damage that never arrived. */
const FEEDBACK_IMMUNITY = 0x3e;
const FEEDBACK_RESISTANCE = 0x3f;
const FEEDBACK_REDUCTION = 0x40;
const FEEDBACK_RESISTANCE_LEFT = 0x42;
const FEEDBACK_REDUCTION_LEFT = 0x43;

/** Told about each amount a protection absorbed. */
export type AbsorptionReport = (feedbackId: number, values: LogValue[]) => void;

/** Tell both sides of a fight what the target's protections absorbed. */
export function reportAbsorptionTo(target: GameObject, attacker: GameObject | undefined): AbsorptionReport {
  return (id, values) => sendFeedbackToBoth(target, attacker, id, [target, ...values]);
}

export function damageFlagsFromChannels(channels: number[]): number {
  let flags = 0;
  for(let i = 0; i < CHANNEL_COUNT && i < channels.length; i++){
    if(channels[i] >= 0 && channels[i] > 0){
      flags |= (1 << i);
    }
  }
  return flags;
}

export function sumDamageChannels(channels: number[]): number {
  let total = 0;
  for(let i = 0; i < CHANNEL_COUNT && i < channels.length; i++){
    if(channels[i] >= 0){
      total += channels[i];
    }
  }
  return total;
}

function collectEffects(object: GameObject, type: GameEffectType): GameEffect[] {
  const effects = object?.effects;
  if(!effects?.length) return [];
  return effects.filter(e => e?.type === type);
}

/** Net percent of these kinds of damage the target shrugs off. */
function damageImmunityPercent(target: GameObject, damageFlags: number): number {
  let percent = 0;
  for(const effect of collectEffects(target, GameEffectType.EffectDamageImmunityIncrease)){
    const flags = effect.getInt(0) || 0;
    if((flags & damageFlags) !== 0){
      percent += effect.getInt(1) || 0;
    }
  }
  for(const effect of collectEffects(target, GameEffectType.EffectDamageImmunityDecrease)){
    const flags = effect.getInt(0) || 0;
    if((flags & damageFlags) !== 0){
      percent -= effect.getInt(1) || 0;
    }
  }

  return percent;
}

/** Best resistance to these kinds of damage. */
function bestDamageResistance(target: GameObject, damageFlags: number): GameEffect | undefined {
  return collectEffects(target, GameEffectType.EffectDamageResistance)
    .filter((effect) => ((effect.getInt(0) || 0) & damageFlags) !== 0)
    .reduce<GameEffect | undefined>((best, effect) => (
      (effect.getInt(1) || 0) > (best?.getInt(1) || 0) ? effect : best
    ), undefined);
}

/** Best damage reduction, unless the attack is powerful enough to get past it. */
function bestDamageReduction(target: GameObject, attackPower: number): GameEffect | undefined {
  const best = collectEffects(target, GameEffectType.EffectDamageReduction)
    .reduce<GameEffect | undefined>((top, effect) => (
      (effect.getInt(0) || 0) > (top?.getInt(0) || 0) ? effect : top
    ), undefined);
  return best && attackPower < (best.getInt(1) || 0) ? best : undefined;
}

/**
 * Apply percent immunity for matching damage flags. Returns remaining damage.
 */
export function applyDamageImmunity(
  target: GameObject,
  damage: number,
  damageFlags: number,
  report?: AbsorptionReport
): number {
  if(damage <= 0 || !target) return Math.max(0, damage);

  const percent = damageImmunityPercent(target, damageFlags);
  if(percent <= 0) return damage;
  const remaining = percent >= 100 ? 0 : Math.max(0, Math.floor(damage * (100 - percent) / 100));
  report?.(FEEDBACK_IMMUNITY, [Math.max(1, damage - remaining), damageWord(damageFlags)]);
  return remaining;
}

/**
 * Best matching DAMAGERESISTANCE; consume limit pool. Returns remaining damage.
 */
export function applyDamageResistance(
  target: GameObject,
  damage: number,
  damageFlags: number,
  report?: AbsorptionReport
): number {
  if(damage <= 0 || !target) return Math.max(0, damage);

  const bestEffect = bestDamageResistance(target, damageFlags);
  if(!bestEffect) return damage;

  const limit = bestEffect.getInt(2) || 0;
  let absorb = Math.min(bestEffect.getInt(1), damage);

  if(limit > 0){
    absorb = Math.min(absorb, limit);
    const remaining = limit - absorb;
    report?.(FEEDBACK_RESISTANCE_LEFT, [absorb, remaining]);
    if(remaining <= 0){
      // Shield HP depleted — drop parent EffectForceShield so its VFX shell
      // (bumped-out progFX) is removed with the resistance package.
      const spellId = bestEffect.getSpellId();
      target.removeEffect(bestEffect);
      if(typeof spellId === 'number' && spellId >= 0){
        for(const effect of collectEffects(target, GameEffectType.EffectForceShield)){
          if(effect.getSpellId() === spellId){
            target.removeEffect(effect);
          }
        }
      }
    }else{
      bestEffect.setInt(2, remaining);
    }
  }else{
    report?.(FEEDBACK_RESISTANCE, [absorb]);
  }

  return Math.max(0, damage - absorb);
}

/**
 * Best DAMAGEREDUCTION; only applies when attackPower < effect bypass power (int[1]).
 */
export function applyDamageReduction(
  target: GameObject,
  damage: number,
  attackPower: number,
  report?: AbsorptionReport
): number {
  if(damage <= 0 || !target) return Math.max(0, damage);

  const bestEffect = bestDamageReduction(target, attackPower);
  if(!bestEffect) return damage;

  const limit = bestEffect.getInt(2) || 0;
  let absorb = Math.min(bestEffect.getInt(0), damage);

  if(limit > 0){
    absorb = Math.min(absorb, limit);
    const remaining = limit - absorb;
    report?.(FEEDBACK_REDUCTION_LEFT, [absorb, remaining]);
    if(remaining <= 0){
      target.removeEffect(bestEffect);
    }else{
      bestEffect.setInt(2, remaining);
    }
  }else{
    report?.(FEEDBACK_REDUCTION, [absorb]);
  }

  return Math.max(0, damage - absorb);
}

/** Whether a hit this hard would hurt the target at all. Uses nothing up. */
export function wouldHurt(target: GameObject, damage: number, damageFlags: number, attackPower: number = 0): boolean {
  let amount = Math.floor(damage * (100 - Math.max(0, damageImmunityPercent(target, damageFlags))) / 100);
  for(const [effect, index] of [
    [bestDamageResistance(target, damageFlags), 1],
    [bestDamageReduction(target, attackPower), 0],
  ] as [GameEffect | undefined, number][]){
    if(!effect) continue;
    const limit = effect.getInt(2) || 0;
    amount -= limit > 0 ? Math.min(limit, effect.getInt(index)) : effect.getInt(index);
  }
  return amount > 0;
}

/**
 * Full mitigation chain. Returns remaining damage (>= 0).
 */
export function mitigateDamageAmount(
  target: GameObject,
  damage: number,
  damageFlags: number,
  attackPower: number = 0,
  report?: AbsorptionReport
): number {
  let amount = Math.max(0, damage);
  amount = applyDamageImmunity(target, amount, damageFlags, report);
  amount = applyDamageResistance(target, amount, damageFlags, report);
  amount = applyDamageReduction(target, amount, attackPower, report);
  return Math.max(0, amount);
}

/**
 * Scale channel values so they sum to resolvedTotal (preserves type proportions).
 */
export function scaleDamageChannels(channels: number[], resolvedTotal: number): void {
  const original = sumDamageChannels(channels);
  if(original <= 0){
    for(let i = 0; i < CHANNEL_COUNT && i < channels.length; i++){
      if(channels[i] >= 0) channels[i] = 0;
    }
    return;
  }
  if(resolvedTotal <= 0){
    for(let i = 0; i < CHANNEL_COUNT && i < channels.length; i++){
      if(channels[i] >= 0) channels[i] = 0;
    }
    return;
  }

  let assigned = 0;
  let lastPositive = -1;
  for(let i = 0; i < CHANNEL_COUNT && i < channels.length; i++){
    if(channels[i] < 0) continue;
    if(channels[i] === 0) continue;
    lastPositive = i;
    const scaled = Math.floor(channels[i] * resolvedTotal / original);
    channels[i] = scaled;
    assigned += scaled;
  }
  if(lastPositive >= 0 && assigned !== resolvedTotal){
    channels[lastPositive] += (resolvedTotal - assigned);
  }
}
