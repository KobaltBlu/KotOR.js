import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import type { GameEffect } from "@engine/effects/GameEffect";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { GameState } from "@engine/runtime/GameState";
import {
  damageTypeFlagToChannel,
  getDamageBonusRank,
  resolveDamageBonusCode,
} from "@engine/combat/damageBonus";

/**
 * Query helpers for effect lists. Most buff effects store values in ints
 * and are consumed at check time (OnApply often only validates).
 */

export function getEffectBonusSum(
  object: GameObject,
  incType: GameEffectType,
  decType: GameEffectType,
  amountIndex: number,
  filter?: (effect: GameEffect) => boolean
): number {
  const effects = object?.effects;
  if(!effects?.length) return 0;
  let total = 0;
  for(let i = 0; i < effects.length; i++){
    const e = effects[i];
    if(!e) continue;
    if(filter && !filter(e)) continue;
    if(e.type === incType){
      total += e.getInt(amountIndex) || 0;
    }else if(e.type === decType){
      total -= e.getInt(amountIndex) || 0;
    }
  }
  return total;
}

/** Ability: int[0]=ABILITY_*, int[1]=amount */
export function getAbilityEffectBonus(object: GameObject, abilityId: number): number {
  return getEffectBonusSum(
    object,
    GameEffectType.EffectAbilityIncrease,
    GameEffectType.EffectAbilityDecrease,
    1,
    (e) => e.getInt(0) === abilityId
  );
}

/**
 * Saving throw effect bonus — GetTotalEffectBonus type 3.
 * int[0]=amount, int[1]=SAVING_THROW_* (0=ALL), int[2]=SAVING_THROW_TYPE_*,
 * int[3]=racialtypes row / race_row_count = any, int[5]=alignment (0=any).
 * Cap at 20 is applied by SavingThrowRoll.
 */
export function getSavingThrowEffectBonus(
  object: GameObject,
  saveKind: number,
  saveType: number = 0,
  versus?: GameObject
): number {
  const effects = object?.effects;
  if(!effects?.length) return 0;

  const { raceCount, race: versusRace, alignment: versusAlign } = describeVersus(versus);

  let total = 0;
  for(let i = 0; i < effects.length; i++){
    const e = effects[i];
    if(!e) continue;
    if(
      e.type !== GameEffectType.EffectSavingThrowIncrease &&
      e.type !== GameEffectType.EffectSavingThrowDecrease
    ){
      continue;
    }
    const kind = e.getInt(1) | 0;
    if(kind !== 0 && kind !== saveKind) continue;
    const type = e.getInt(2) | 0;
    if(type !== 0 && type !== (saveType | 0)) continue;
    const race = e.getInt(3);
    if(race !== raceCount && race !== versusRace) continue;
    const align = e.getInt(5) | 0;
    if(align !== 0 && align !== versusAlign) continue;
    const amount = e.getInt(0) || 0;
    if(e.type === GameEffectType.EffectSavingThrowIncrease){
      total += amount;
    }else{
      total -= amount;
    }
  }
  return total;
}

type Versus = { raceCount: number; race: number; alignment: number };

/** The race and good/evil code (1 neutral, 2 light, 3 dark) a bonus limited to one of them is compared with. */
function describeVersus(versus?: GameObject): Versus {
  const raceCount = GameState.SWRuleSet?.racialTypeCount ?? 0;
  if(!versus) return { raceCount, race: raceCount, alignment: 0 };
  const race = (versus as any).getRace?.() ?? (versus as any).race ?? raceCount;
  const ge = (versus as any).getGoodEvil?.() ?? 50;
  return { raceCount, race, alignment: ge < 41 ? 3 : (ge > 59 ? 2 : 1) };
}

function getEffectSpell(effect: GameEffect): number {
  return effect.getSpellId?.() ?? -1;
}

/** Race and alignment limits of attack and damage bonuses. */
function effectCountsAgainst(effect: GameEffect, versus: Versus): boolean {
  const race = effect.getInt(2) | 0;
  if(race !== versus.raceCount && race !== versus.race) return false;
  const alignment = effect.getInt(4) | 0;
  return alignment === 0 || alignment === versus.alignment;
}

/**
 * Attack bonus from effects. int[0]=bonus, int[1]=kind of attack it is limited
 * to (0 = any), int[2]=race (race count = any), int[4]=alignment (0 = any).
 * Bonuses limited to one hand all add up; of the others, only the highest from
 * each spell counts.
 */
export function getAttackEffectBonus(
  object: GameObject,
  options: { attackType?: number; versus?: GameObject } = {}
): number {
  const effects = object?.effects;
  if(!effects?.length) return 0;
  const attackType = options.attackType ?? 1;
  const versus = describeVersus(options.versus);
  const bestUp = new Map<number, number>();
  const bestDown = new Map<number, number>();
  let total = 0;
  for(let i = 0; i < effects.length; i++){
    const e = effects[i];
    const increase = e?.type === GameEffectType.EffectAttackIncrease;
    if(!increase && e?.type !== GameEffectType.EffectAttackDecrease) continue;
    const hand = e.getInt(1) | 0;
    if(!attackTypeMatches(hand, attackType) || !effectCountsAgainst(e, versus)) continue;
    const amount = e.getInt(0) || 0;
    const spellId = getEffectSpell(e);
    if(hand === 0 && spellId !== -1){
      const best = increase ? bestUp : bestDown;
      best.set(spellId, Math.max(best.get(spellId) ?? 0, amount));
      continue;
    }
    total += increase ? amount : -amount;
  }
  for(const amount of bestUp.values()) total += amount;
  for(const amount of bestDown.values()) total -= amount;
  return total;
}

const MAX_FORCE_RESISTANCE = 128;

/** Force resistance: the highest bonus less the highest penalty. int[0]=amount */
export function getForceResistanceBonus(object: GameObject): number {
  let bonus = 0;
  let penalty = 0;
  for(const effect of object?.effects ?? []){
    const amount = Math.min(effect.getInt(0) | 0, MAX_FORCE_RESISTANCE);
    if(effect.type === GameEffectType.EffectForceResistanceIncrease) bonus = Math.max(bonus, amount);
    else if(effect.type === GameEffectType.EffectForceResistanceDecrease) penalty = Math.max(penalty, amount);
  }
  return Math.max(0, bonus - penalty);
}

/**
 * Sum DamageIncrease / DamageDecrease effects.
 * int[0] = DAMAGE_BONUS_* (iprp_damagecost row); int[1] = DAMAGE_TYPE_* flags.
 * Returns total flat-equivalent for BASE packaging (legacy callers).
 */
export function getDamageIncreaseBonus(object: GameObject, options: DamageBonusOptions = {}): number {
  return getDamageIncreaseBonusesByChannel(object, options).reduce((a, b) => a + b, 0);
}

export type DamageBonusOptions = {
  maximize?: boolean;
  minimize?: boolean;
  critMultiplier?: number;
  weaponAttackType?: number;
  /** What is being hit; bonuses against a race or alignment need it. */
  versus?: GameObject;
};

/**
 * WEAPON_ATTACK_TYPE: 1 main hand, 2 off hand, 3 creature weapon, 6 extra
 * attack, 7 unarmed, 8 extra unarmed. The extra attacks also take the bonuses
 * of the hand they are made with.
 */
export function attackTypeMatches(limit: number, attackType: number): boolean {
  if(!limit || limit === attackType) return true;
  if(attackType === 6) return limit === 1 || limit === 3;
  if(attackType === 8) return limit === 7;
  return false;
}

/**
 * Per-channel EffectDamageIncrease/Decrease amounts (GetTotalEffectBonus type 2).
 * Rolls dice codes from iprp_damagecost; physical/elemental go to flag bit indices.
 * int[2] limits a bonus to one race (race count = any) and int[4] to one
 * alignment (0 = any). int[5] limits it to one kind of attack (0 = any); it is
 * only left out when the attack is known to be another kind.
 *
 * A critical hit rolls bonus dice again. A flat bonus tied to one kind of
 * attack, as weapons give, is only added once, and in TSL a bonus that isn't
 * tied is too, dice or not. Of the bonuses that aren't tied,
 * the highest from each spell counts for every damage type; of the penalties
 * that are, only the worst.
 */
export function getDamageIncreaseBonusesByChannel(
  object: GameObject,
  options: DamageBonusOptions = {}
): number[] {
  const channels = new Array(16).fill(0);
  const effects = object?.effects;
  if(!effects?.length) return channels;
  const versus = describeVersus(options.versus);
  // Effects of which only the highest code counts, by the group they compete in.
  const highest = new Map<string, { code: number; channel: number; increase: boolean; tied: boolean }>();
  const untiedMultiplies = GameState.GameKey !== GameEngineType.TSL;
  const add = (code: number, channel: number, increase: boolean, tied: boolean) => {
    if(tied && !increase){
      channels[channel] -= code;
      return;
    }
    const multiplies = tied ? code >= 6 : untiedMultiplies;
    const amount = resolveDamageBonusCode(code, multiplies ? options : { ...options, critMultiplier: 1 });
    channels[channel] += increase ? amount : -amount;
  };

  for(let i = 0; i < effects.length; i++){
    const e = effects[i];
    if(!e?.applied) continue;
    if(
      e.type !== GameEffectType.EffectDamageIncrease &&
      e.type !== GameEffectType.EffectDamageDecrease
    ){
      continue;
    }
    if(
      options.weaponAttackType !== undefined &&
      !attackTypeMatches(e.getInt(5) | 0, options.weaponAttackType)
    ) continue;
    if(!effectCountsAgainst(e, versus)) continue;
    const code = e.getInt(0) | 0;
    if(code <= 0) continue;
    const channel = damageTypeFlagToChannel(e.getInt(1) | 0);
    const increase = e.type === GameEffectType.EffectDamageIncrease;
    const tied = (e.getInt(5) | 0) !== 0;
    const spellId = getEffectSpell(e);
    if(tied ? increase : spellId === -1){
      add(code, channel, increase, tied);
      continue;
    }
    const group = tied ? `tied:${channel}` : `${increase}:${spellId}:${channel}`;
    const best = highest.get(group);
    if(!best || getDamageBonusRank(code) > getDamageBonusRank(best.code)){
      highest.set(group, { code, channel, increase, tied });
    }
  }
  for(const best of highest.values()) add(best.code, best.channel, best.increase, best.tied);
  return channels;
}

/** Detect flags: See Invisible = 0x01, Ultra = 0x02, True Seeing = 0x04. */
export const DETECT_FLAG_SEE_INVISIBLE = 0x01;
export const DETECT_FLAG_ULTRA_VISION = 0x02;
export const DETECT_FLAG_TRUE_SEEING = 0x04;

export function getDetectFlags(observer: GameObject): number {
  let flags = 0;
  const creatureFlags = (observer as any)?.visionFlags;
  if(typeof creatureFlags === 'number'){
    flags |= creatureFlags & (DETECT_FLAG_SEE_INVISIBLE | DETECT_FLAG_ULTRA_VISION | DETECT_FLAG_TRUE_SEEING);
  }
  const effects = observer?.effects;
  if(!effects?.length) return flags;
  for(let i = 0; i < effects.length; i++){
    const e = effects[i];
    if(!e) continue;
    if(e.type === GameEffectType.EffectSeeInvisible){
      flags |= DETECT_FLAG_SEE_INVISIBLE;
    }else if(e.type === GameEffectType.EffectUltraVision){
      flags |= DETECT_FLAG_ULTRA_VISION;
    }else if(e.type === GameEffectType.EffectTrueseeing){
      flags |= DETECT_FLAG_TRUE_SEEING;
    }
  }
  return flags;
}
