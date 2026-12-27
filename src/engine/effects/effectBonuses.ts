import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import type { GameEffect } from "@engine/effects/GameEffect";
import type { Creature } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { CombatFeatType } from "@core/enums/combat/CombatFeatType";
import { isItem } from "@engine/module/guards/isItem";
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

/**
 * What an effect came from: the item that gives it, else the spell. Effects
 * with neither have no source and never compete with each other.
 */
function getEffectSource(effect: GameEffect): string | undefined {
  const creator = effect.getCreator?.();
  if(creator && typeof creator === 'object' && isItem(creator)) return `item:${creator.id}`;
  const spellId = getEffectSpell(effect);
  return spellId === -1 ? undefined : `spell:${spellId}`;
}

/** Sum of the highest amount from each source. */
function sumHighestPerSource(effects: GameEffect[], amountIndex: number): number {
  const highest = new Map<string, number>();
  let total = 0;
  for(const effect of effects){
    const amount = effect.getInt(amountIndex) || 0;
    const source = getEffectSource(effect);
    if(source === undefined){
      total += amount;
      continue;
    }
    highest.set(source, Math.max(highest.get(source) ?? 0, amount));
  }
  for(const amount of highest.values()) total += amount;
  return total;
}

/** Most that bonuses and penalties can add up to, before one is taken from the other. */
type BonusLimits = { increase: number; decrease: number };

function getLimits(k1: BonusLimits, tsl: BonusLimits): BonusLimits {
  return GameState.GameKey === GameEngineType.TSL ? tsl : k1;
}

/**
 * Ability: int[0]=ABILITY_*, int[1]=amount. Only the highest bonus from each
 * item or spell counts; penalties all add up. Worn items share the limits.
 */
export function getAbilityEffectBonus(object: GameObject, abilityId: number, worn: Item[] = []): number {
  const effects = object?.effects ?? [];
  const increases: GameEffect[] = [];
  let decrease = 0;
  for(const e of effects){
    if(!e || e.getInt(0) !== abilityId) continue;
    if(e.type === GameEffectType.EffectAbilityIncrease) increases.push(e);
    else if(e.type === GameEffectType.EffectAbilityDecrease) decrease += e.getInt(1) || 0;
  }
  const limits = getLimits({ increase: 20, decrease: 30 }, { increase: 60, decrease: 90 });
  let increase = sumHighestPerSource(increases, 1);
  for(const item of worn){
    increase += item.getAbilityBonus(abilityId);
    decrease += item.getAbilityPenalty(abilityId);
  }
  return Math.min(increase, limits.increase) - Math.min(decrease, limits.decrease);
}

/**
 * Skill: int[0]=SKILL_* (255 = all), int[1]=amount, int[2]=race (race count =
 * any), int[4]=alignment (0 = any). The highest from each item or spell counts.
 */
export function getSkillEffectBonus(object: GameObject, skillId: number, versus?: GameObject): number {
  const effects = object?.effects;
  if(!effects?.length) return 0;
  const against = describeVersus(versus);
  const increases: GameEffect[] = [];
  const decreases: GameEffect[] = [];
  for(const e of effects){
    const increase = e?.type === GameEffectType.EffectSkillIncrease;
    if(!increase && e?.type !== GameEffectType.EffectSkillDecrease) continue;
    const skill = e.getInt(0) | 0;
    if((skill !== 0xff && skill !== skillId) || !effectCountsAgainst(e, against)) continue;
    (increase ? increases : decreases).push(e);
  }
  const limits = getLimits({ increase: 30, decrease: 30 }, { increase: 90, decrease: 90 });
  return Math.min(sumHighestPerSource(increases, 1), limits.increase) -
    Math.min(sumHighestPerSource(decreases, 1), limits.decrease);
}

/** TSL Survival: the fewer hit points left, the better the saves. */
function getSurvivalSaveBonus(object: GameObject): number {
  if(GameState.GameKey !== GameEngineType.TSL) return 0;
  const creature = object as Creature;
  if(!creature.getHasFeat?.(CombatFeatType.SURVIVAL)) return 0;
  const percent = (creature.getHP() / creature.getMaxHP()) * 100;
  if(!(percent >= 0) || percent >= 50) return 0;
  if(percent >= 40) return 1;
  if(percent >= 30) return 2;
  if(percent >= 20) return 3;
  return percent >= 10 ? 4 : 5;
}

/**
 * Saving throw effect bonus — GetTotalEffectBonus type 3.
 * int[0]=amount, int[1]=SAVING_THROW_* (0=ALL), int[2]=SAVING_THROW_TYPE_*,
 * int[3]=racialtypes row / race_row_count = any, int[5]=alignment (0=any).
 * The highest from each item or spell counts.
 */
export function getSavingThrowEffectBonus(
  object: GameObject,
  saveKind: number,
  saveType: number = 0,
  versus?: GameObject
): number {
  const effects = object?.effects;
  if(!effects) return 0;

  const { raceCount, race: versusRace, alignment: versusAlign } = describeVersus(versus);

  const increases: GameEffect[] = [];
  const decreases: GameEffect[] = [];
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
    (e.type === GameEffectType.EffectSavingThrowIncrease ? increases : decreases).push(e);
  }
  const limits = getLimits({ increase: 20, decrease: 20 }, { increase: 60, decrease: 60 });
  return Math.min(sumHighestPerSource(increases, 0) + getSurvivalSaveBonus(object), limits.increase) -
    Math.min(sumHighestPerSource(decreases, 0), limits.decrease);
}

type Versus = { raceCount: number; race: number; alignment: number };

/** The race and good/evil code (1 neutral, 2 light, 3 dark) a bonus limited to one of them is compared with. */
export function describeVersus(versus?: GameObject): Versus {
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
 * each spell counts. Bonuses and penalties are limited before they are combined.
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
  let up = 0;
  let down = 0;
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
    if(increase) up += amount;
    else down += amount;
  }
  for(const amount of bestUp.values()) up += amount;
  for(const amount of bestDown.values()) down += amount;
  const limits = getLimits({ increase: 20, decrease: 20 }, { increase: 60, decrease: 60 });
  return Math.min(up, limits.increase) - Math.min(down, limits.decrease);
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

const sumOf = (amounts: number[]) => amounts.reduce((total, amount) => total + amount, 0);

/** Damage bonuses less penalties, each limited first. Attacks themselves have no such limit. */
export function limitDamageBonus(increase: number, decrease: number): number {
  const limits = getLimits({ increase: 36, decrease: 36 }, { increase: 108, decrease: 108 });
  return Math.min(increase, limits.increase) - Math.min(decrease, limits.decrease);
}

/**
 * All damage bonuses and penalties from effects as the equipment screen counts them.
 * int[0] = DAMAGE_BONUS_* (iprp_damagecost row); int[1] = DAMAGE_TYPE_* flags.
 */
export function getDamageIncreaseBonus(object: GameObject, options: DamageBonusOptions = {}): number {
  const { increases, decreases } = getDamageBonusParts(object, options);
  const increase = sumOf(increases);
  if(!options.minimize) return limitDamageBonus(increase, sumOf(decreases));
  // The least is the limited most, less what the dice can fall short of it.
  const most = getDamageBonusParts(object, { ...options, minimize: false, maximize: true });
  const highest = sumOf(most.increases);
  return limitDamageBonus(highest, sumOf(decreases)) - (highest - increase);
}

export type DamageBonusOptions = {
  maximize?: boolean;
  minimize?: boolean;
  critMultiplier?: number;
  weaponAttackType?: number;
  /** What is being hit; bonuses against a race or alignment need it. */
  versus?: GameObject;
  /** Only the bonuses tied to one kind of attack, as weapons give, or only the others. */
  tied?: boolean;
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
  const { increases, decreases } = getDamageBonusParts(object, options);
  return increases.map((amount, channel) => amount - decreases[channel]);
}

/** The same with bonuses and penalties apart, both as positive amounts. */
export function getDamageBonusParts(
  object: GameObject,
  options: DamageBonusOptions = {}
): { increases: number[]; decreases: number[] } {
  const increases: number[] = new Array(16).fill(0);
  const decreases: number[] = new Array(16).fill(0);
  const effects = object?.effects;
  if(!effects?.length) return { increases, decreases };
  const versus = describeVersus(options.versus);
  // Effects of which only the highest code counts, by the group they compete in.
  const highest = new Map<string, { code: number; channel: number; increase: boolean; tied: boolean }>();
  const untiedMultiplies = GameState.GameKey !== GameEngineType.TSL;
  const add = (code: number, channel: number, increase: boolean, tied: boolean) => {
    if(tied && !increase){
      decreases[channel] += code;
      return;
    }
    const multiplies = tied ? code >= 6 : untiedMultiplies;
    const amount = resolveDamageBonusCode(code, multiplies ? options : { ...options, critMultiplier: 1 });
    (increase ? increases : decreases)[channel] += amount;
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
    if(options.tied !== undefined && options.tied !== tied) continue;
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
  return { increases, decreases };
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
