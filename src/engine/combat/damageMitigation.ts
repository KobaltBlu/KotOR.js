import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import type { GameEffect } from "@engine/effects/GameEffect";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { FEAT_WOOKIEE_TOUGHNESS, FEAT_WOOKIEE_TOUGHNESS_II, FEAT_WOOKIEE_TOUGHNESS_III } from "@engine/rules/hitPointBonus";
import { GameState } from "@engine/runtime/GameState";
import { damageWord, sendFeedbackToBoth, type LogValue } from "@engine/combat/combatLog";

/**
 * -shaped damage mitigation (onApply / GetDamageRoll):
 * Immunity → Resistance → Reduction.
 * Resistance int[0]=flags, int[1]=amount, int[2]=limit (0=infinite),
 * int[3]=damage kinds that wear it down twice as fast, int[4]=1 for an energy
 * shield in TSL, which power attacks wear down faster.
 * Reduction int[0]=amount, int[1]=bypass power, int[2]=limit.
 * Immunity Increase int[0]=flags, int[1]=percent.
 */

const CHANNEL_COUNT = 15;

const FEAT_IMPROVED_TOUGHNESS = 123;
/** TSL's Ignore Pain and Inner Strength; only the best one counts. */
const PAIN_FEATS = [
  { feats: [152, 171], percent: 15 },
  { feats: [151, 170], percent: 10 },
  { feats: [150, 169], percent: 5 },
];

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

/** Percent of each kind of damage the target shrugs off, -100 to 100. Below 0 it is hurt more. */
function damageImmunities(target: GameObject): number[] {
  const percents: number[] = new Array(CHANNEL_COUNT).fill(0);
  const add = (type: GameEffectType, sign: number) => {
    for(const effect of collectEffects(target, type)){
      const flags = effect.getInt(0) || 0;
      // An effect counts for the first kind of damage it names
      const kind = percents.findIndex((_, i) => (flags & (1 << i)) !== 0);
      if(kind >= 0) percents[kind] += sign * (effect.getInt(1) || 0);
    }
  };
  add(GameEffectType.EffectDamageImmunityIncrease, 1);
  add(GameEffectType.EffectDamageImmunityDecrease, -1);
  return percents.map((percent) => Math.max(-100, Math.min(100, percent)));
}

/**
 * Percent a hit of these kinds loses. The least protected kind decides, but one
 * without any protection at all gives way to the next kind.
 */
function damageImmunityPercent(target: GameObject, damageFlags: number): number {
  let lowest = 0;
  damageImmunities(target).forEach((percent, i) => {
    if((damageFlags & (1 << i)) !== 0 && (lowest === 0 || percent < lowest)) lowest = percent;
  });
  return lowest;
}

/** Any immunity stops at least 1 point; a weakness gives a negative amount. */
function immunityAbsorbs(percent: number, damage: number): number {
  const absorbed = Math.trunc(percent * damage / 100);
  return percent > 0 ? Math.max(1, absorbed) : absorbed;
}

/** What the target's toughness feats take off a hit. */
function toughnessAbsorbs(target: GameObject, damage: number): number {
  const has = (feat: number): boolean => !!(target as { getHasFeat?(id: number): boolean }).getHasFeat?.(feat);
  if(GameState.GameKey !== GameEngineType.TSL){
    return (has(FEAT_IMPROVED_TOUGHNESS) ? 2 : 0) + (has(FEAT_WOOKIEE_TOUGHNESS) ? 2 : 0);
  }

  let left = damage;
  const tier = PAIN_FEATS.find(({ feats }) => feats.some(has));
  if(tier) left -= Math.trunc(left * tier.percent / 100);
  if(has(FEAT_IMPROVED_TOUGHNESS)) left -= Math.max(2, Math.trunc(left * 10 / 100));
  if(has(FEAT_WOOKIEE_TOUGHNESS_III)) left -= 8 + Math.trunc(Math.max(0, left - 8) * 10 / 100);
  else if(has(FEAT_WOOKIEE_TOUGHNESS_II)) left -= 5 + Math.trunc(Math.max(0, left - 5) * 5 / 100);
  else if(has(FEAT_WOOKIEE_TOUGHNESS)) left -= 2;
  return damage - left;
}

/**
 * What a protection takes off a hit and what is left of its limited pool. The
 * whole hit wears the pool down, not just the part it stopped; the hit that
 * empties it is still met by everything that was left.
 */
function drawOnPool(perHit: number, limit: number, drain: number): { absorbs: number; left: number } {
  if(limit <= 0) return { absorbs: perHit, left: 0 };
  if(limit <= drain) return { absorbs: limit, left: 0 };
  return { absorbs: perHit, left: limit - drain };
}

/** How many times over a hit counts against a resistance's pool. */
function resistanceWear(target: GameObject, resistance: GameEffect, damageFlags: number, powerAttack: boolean): number {
  const weak = collectEffects(target, GameEffectType.EffectDamageResistance)
    .some((effect) => ((effect.getInt(3) || 0) & damageFlags) !== 0);
  return 1 + (weak ? 1 : 0) + (powerAttack && resistance.getInt(4) === 1 ? 1 : 0);
}

/** Best resistance to these kinds of damage. */
function bestDamageResistance(target: GameObject, damageFlags: number): GameEffect | undefined {
  return collectEffects(target, GameEffectType.EffectDamageResistance)
    .filter((effect) => ((effect.getInt(0) || 0) & damageFlags) !== 0)
    .reduce<GameEffect | undefined>((best, effect) => (
      (effect.getInt(1) || 0) > (best?.getInt(1) || 0) ? effect : best
    ), undefined);
}

function bestDamageReduction(target: GameObject): GameEffect | undefined {
  return collectEffects(target, GameEffectType.EffectDamageReduction)
    .reduce<GameEffect | undefined>((top, effect) => (
      (effect.getInt(0) || 0) > (top?.getInt(0) || 0) ? effect : top
    ), undefined);
}

/**
 * Apply percent immunity for matching damage flags. Returns remaining damage,
 * which is more than before for a target weak to it.
 */
export function applyDamageImmunity(
  target: GameObject,
  damage: number,
  damageFlags: number,
  report?: AbsorptionReport
): number {
  if(damage <= 0 || !target) return Math.max(0, damage);

  const percent = damageImmunityPercent(target, damageFlags);
  const absorbed = immunityAbsorbs(percent, damage);
  if(percent > 0) report?.(FEEDBACK_IMMUNITY, [absorbed, damageWord(damageFlags)]);
  return damage - absorbed;
}

/**
 * Best matching DAMAGERESISTANCE, which consumes its limit pool, then the
 * toughness feats. Returns remaining damage.
 */
export function applyDamageResistance(
  target: GameObject,
  damage: number,
  damageFlags: number,
  report?: AbsorptionReport,
  powerAttack: boolean = false
): number {
  if(damage <= 0 || !target) return Math.max(0, damage);

  const toughness = toughnessAbsorbs(target, damage);
  const bestEffect = bestDamageResistance(target, damageFlags);
  if(!bestEffect) return Math.max(0, damage - toughness);

  const limit = bestEffect.getInt(2) || 0;
  const wear = damage * resistanceWear(target, bestEffect, damageFlags, powerAttack);
  const { absorbs, left } = drawOnPool(bestEffect.getInt(1), limit, wear);

  if(limit > 0){
    const shown = Math.min(absorbs, wear);
    report?.(FEEDBACK_RESISTANCE_LEFT, [shown, limit - shown]);
    if(left <= 0){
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
      bestEffect.setInt(2, left);
    }
  }else{
    report?.(FEEDBACK_RESISTANCE, [Math.min(absorbs, wear)]);
  }

  return Math.max(0, damage - toughness - absorbs);
}

/**
 * Best DAMAGEREDUCTION; only helps when attackPower < effect bypass power
 * (int[1]), but any hit wears a limited one down.
 */
export function applyDamageReduction(
  target: GameObject,
  damage: number,
  attackPower: number,
  report?: AbsorptionReport
): number {
  if(damage <= 0 || !target) return Math.max(0, damage);

  const bestEffect = bestDamageReduction(target);
  if(!bestEffect) return damage;

  const limit = bestEffect.getInt(2) || 0;
  const { absorbs, left } = drawOnPool(bestEffect.getInt(0), limit, damage);
  if(limit > 0){
    if(left <= 0) target.removeEffect(bestEffect);
    else bestEffect.setInt(2, left);
  }
  if(attackPower >= (bestEffect.getInt(1) || 0)) return damage;

  const shown = Math.min(absorbs, damage);
  if(limit > 0) report?.(FEEDBACK_REDUCTION_LEFT, [shown, limit - shown]);
  else report?.(FEEDBACK_REDUCTION, [shown]);

  return Math.max(0, damage - absorbs);
}

/** What a hit this hard would do to the target, protections included. Uses nothing up. */
export function estimateDamage(target: GameObject, damage: number, damageFlags: number, attackPower: number = 0): number {
  if(damage <= 0) return 0;
  let amount = damage - immunityAbsorbs(damageImmunityPercent(target, damageFlags), damage);
  const toughness = toughnessAbsorbs(target, amount);
  const resistance = bestDamageResistance(target, damageFlags);
  if(resistance){
    const wear = amount * resistanceWear(target, resistance, damageFlags, false);
    amount -= drawOnPool(resistance.getInt(1), resistance.getInt(2) || 0, wear).absorbs;
  }
  amount = Math.max(0, amount - toughness);
  const reduction = bestDamageReduction(target);
  if(reduction && attackPower < (reduction.getInt(1) || 0)){
    amount -= drawOnPool(reduction.getInt(0), reduction.getInt(2) || 0, amount).absorbs;
  }
  return Math.max(0, amount);
}

/** Whether a hit this hard would hurt the target at all. Uses nothing up. */
export function wouldHurt(target: GameObject, damage: number, damageFlags: number, attackPower: number = 0): boolean {
  return estimateDamage(target, damage, damageFlags, attackPower) > 0;
}

/**
 * Full mitigation chain. Returns remaining damage (>= 0).
 */
export function mitigateDamageAmount(
  target: GameObject,
  damage: number,
  damageFlags: number,
  attackPower: number = 0,
  report?: AbsorptionReport,
  powerAttack: boolean = false
): number {
  let amount = Math.max(0, damage);
  amount = applyDamageImmunity(target, amount, damageFlags, report);
  amount = applyDamageResistance(target, amount, damageFlags, report, powerAttack);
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
