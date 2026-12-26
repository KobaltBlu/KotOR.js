import { AttackResult } from "@core/enums/combat/AttackResult";
import { CombatFeatType } from "@core/enums/combat/CombatFeatType";
import { DamageType } from "@core/enums/combat/DamageType";
import { DiceType } from "@core/enums/combat/DiceType";
import { WeaponWield } from "@core/enums/combat/WeaponWield";
import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { GameEffectSetStateType } from "@core/enums/effects/GameEffectSetStateType";
import { GameEffectSubType } from "@core/enums/effects/GameEffectSubType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { Dice } from "@core/utility/Dice";
import { hasImmunityType } from "@engine/effects/hasteSlow";
import { GameState } from "@engine/runtime/GameState";
import type { GameEffect } from "@engine/effects/GameEffect";
import type { Creature } from "@engine/module/creature/Creature";

/**
 * TSL: what an attacker's feats do to the target of a hit beside damage. Only
 * the first blow of an attack counts.
 *
 * @file weaponFeatEffects.ts
 */

/** The hit the feats answer to. */
export interface FeatHit {
  result: AttackResult;
  /** Kind of attack; 7 and 8 are bare hands. */
  attackType: number;
  /** Wield type of the weapon in hand. */
  wield: number;
  ranged: boolean;
  /** Feat the attack was ordered with, 0 for none. */
  featId: number;
  /** The feat of the attack already put the target in a state. */
  stateApplied: boolean;
}

/** Ranks from lowest to highest. */
const ARM_STRIKES = [CombatFeatType.REPULSOR_STRIKE, CombatFeatType.ELECTRICAL_STRIKE, CombatFeatType.GRAVITONIC_STRIKE];
const ECHANI_STRIKES = [CombatFeatType.ECHANI_STRIKE_I, CombatFeatType.ECHANI_STRIKE_II, CombatFeatType.ECHANI_STRIKE_III];
const ASSASSIN_PROTOCOLS = [CombatFeatType.ASSASSIN_PROTOCOL_I, CombatFeatType.ASSASSIN_PROTOCOL_II, CombatFeatType.ASSASSIN_PROTOCOL_III];
const POWER_ATTACKS = [CombatFeatType.POWER_ATTACK, CombatFeatType.IMPROVED_POWER_ATTACK, CombatFeatType.MASTER_POWER_ATTACK];
const POWER_BLASTS = [CombatFeatType.POWER_BLAST, CombatFeatType.IMPROVED_POWER_BLAST, CombatFeatType.MASTER_POWER_BLAST];

/** Chance of the slow or the knockdown, by rank. */
const STRIKE_CHANCE = [0, 10, 15, 20];
const ASSASSIN_CHANCE = 20;
const STRIKE_DC = 15;
const ASSASSIN_DC = 10;
const SLOW_PERCENT = 50;
const SLOW_SECONDS = 6;
const KNOCKDOWN_SECONDS = 0.1;
const SHIELD_REMOVAL_VISUAL = 8001;
const IMMUNITY_SLOW = 9;
const IMMUNITY_MOVEMENT_SPEED_DECREASE = 24;

const UNARMED_ATTACKS = [7, 8];
const BLASTERS = [WeaponWield.BLASTER_PISTOL, WeaponWield.BLASTER_RIFLE];

const percent = () => Math.floor(Math.random() * 100);
const modifier = (score: number) => Math.floor((score - 10) / 2);

function rankOf(creature: Creature, feats: CombatFeatType[]): number {
  for(let rank = feats.length; rank > 0; rank--){
    if(creature.getHasFeat(feats[rank - 1])) return rank;
  }
  return 0;
}

/**
 * Roll the attacker's feats for a hit.
 * @returns the effects for the target, and whether it is thrown down
 */
export function createWeaponFeatEffects(
  attacker: Creature, target: Creature, hit: FeatHit
): { effects: GameEffect[]; state?: GameEffectSetStateType } {
  const effects: GameEffect[] = [];
  if(GameState.GameKey !== GameEngineType.TSL) return { effects };

  const factory = GameState.GameEffectFactory;
  const level = attacker.getTotalClassLevel() & 0xff;
  const critical = hit.result === AttackResult.CRITICAL_HIT;
  const unarmed = !hit.ranged && UNARMED_ATTACKS.includes(hit.attackType);
  let state: GameEffectSetStateType | undefined;

  const add = (effect: GameEffect, seconds = 0, ...ints: number[]) => {
    effect.setCreator(attacker);
    effect.setDurationType(seconds ? GameEffectDurationType.TEMPORARY : GameEffectDurationType.INSTANT);
    effect.setDuration(seconds);
    ints.forEach((value, i) => effect.setInt(i, value));
    effects.push(effect);
    return effect;
  };
  const saves = (dc: number) => !!target.fortitudeSave(dc, 0, attacker);
  const knockDown = () => {
    add(new factory.EffectForcePushed(), KNOCKDOWN_SECONDS);
    state = GameEffectSetStateType.KNOCKDOWN;
  };

  if(hit.ranged){
    const rank = BLASTERS.includes(hit.wield) ? rankOf(attacker, ASSASSIN_PROTOCOLS) : 0;
    if(rank && critical && percent() < ASSASSIN_CHANCE && !saves(level + ASSASSIN_DC)){
      add(new factory.EffectAssassinate(), 0, rank);
    }
    if(critical && POWER_BLASTS.includes(hit.featId) && !saves(level + 2 * modifier(attacker.getDEX()))){
      knockDown();
    }
    return { effects, state };
  }

  const strike = unarmed ? rankOf(attacker, ARM_STRIKES) : 0;
  if(strike){
    const damage = new factory.EffectDamage();
    damage.setUnmitigated(DamageType.ELECTRICAL, Dice.roll(strike, DiceType.d6));
    add(damage);
    const immune = hasImmunityType(target, IMMUNITY_SLOW, attacker)
      || hasImmunityType(target, IMMUNITY_MOVEMENT_SPEED_DECREASE, attacker);
    if(!immune && percent() < STRIKE_CHANCE[strike] && !saves(level + STRIKE_DC)){
      add(new factory.EffectMovementSpeedDecrease(), SLOW_SECONDS, SLOW_PERCENT).setSubType(GameEffectSubType.MAGICAL);
    }
  }

  if(critical && POWER_ATTACKS.includes(hit.featId) && !saves(level + 2 * modifier(attacker.getSTR()))){
    knockDown();
  }
  if(hit.featId === CombatFeatType.SHIELD_BREAKER){
    add(new factory.EffectVisualEffect(), 0, SHIELD_REMOVAL_VISUAL);
    add(new factory.EffectDestroyShields());
  }

  const echani = unarmed && !hit.stateApplied && state === undefined ? rankOf(attacker, ECHANI_STRIKES) : 0;
  if(echani && !saves(level + STRIKE_DC) && percent() < STRIKE_CHANCE[echani]){
    knockDown();
  }
  return { effects, state };
}
