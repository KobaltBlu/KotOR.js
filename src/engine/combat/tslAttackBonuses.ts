import { CombatFeatType } from "@core/enums/combat/CombatFeatType";
import { DiceType } from "@core/enums/combat/DiceType";
import { WeaponWield } from "@core/enums/combat/WeaponWield";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { Dice } from "@core/utility/Dice";
import { GameState } from "@engine/runtime/GameState";
import type { Creature } from "@engine/module/creature/Creature";

/**
 * What TSL adds to attack rolls and damage for feats, the party around the
 * attacker, and kills made in a Fury.
 *
 * @file tslAttackBonuses.ts
 */

const CRUSH_OPPOSITION_III = 146;
const CRUSH_OPPOSITION_VI = 149;
const INSPIRE_FOLLOWERS_III = 169;
const INSPIRE_FOLLOWERS_VI = 172;
const MAKASHI = 259;

const DARK_SIDE_MAX = 40;
const LIGHT_SIDE_MIN = 60;
const MAX_FURY_KILLS = 6;

const DUAL_STRIKES = [CombatFeatType.DUAL_STRIKE, CombatFeatType.IMPROVED_DUAL_STRIKE, CombatFeatType.MASTER_DUAL_STRIKE];
/** Feat and what it adds, best rank first. */
const PRECISE_SHOTS: [CombatFeatType, number][] = [
  [CombatFeatType.PRECISE_SHOT_V, 8],
  [CombatFeatType.PRECISE_SHOT_IV, 6],
  [CombatFeatType.PRECISE_SHOT_III, 4],
  [CombatFeatType.PRECISE_SHOT_II, 2],
  [CombatFeatType.PRECISE_SHOT_I, 1],
];
/** Lowest rank first; each rank adds a d4 to a bare-handed hit. */
const ECHANI_STRIKES = [CombatFeatType.ECHANI_STRIKE_I, CombatFeatType.ECHANI_STRIKE_II, CombatFeatType.ECHANI_STRIKE_III];
const UNARMED_SPECIALIST = [
  CombatFeatType.UNARMED_SPECIALIST_I, CombatFeatType.UNARMED_SPECIALIST_II,
  CombatFeatType.UNARMED_SPECIALIST_III, CombatFeatType.UNARMED_SPECIALIST_IV,
  CombatFeatType.UNARMED_SPECIALIST_V, CombatFeatType.UNARMED_SPECIALIST_VI,
  CombatFeatType.UNARMED_SPECIALIST_VII, CombatFeatType.UNARMED_SPECIALIST_VIII,
];
const UNARMED_ATTACKS = [7, 8];

const isTSL = () => GameState.GameKey === GameEngineType.TSL;
const party = (): Creature[] => GameState.PartyManager?.party ?? [];
const player = (): Creature | undefined => GameState.PartyManager?.Player;
const modifier = (score: number) => Math.floor((score - 10) / 2);

export interface PowerBonus {
  /** The power behind the bonus, 0 for none. */
  power: number;
  amount: number;
}

/**
 * The better of a pair of party powers. The player's own counts only for the
 * player; a companion's counts for everybody in the party.
 */
function bestPartyPower(member: Creature, lesser: number, greater: number, sign: number, onItsSide: (creature: Creature) => boolean): PowerBonus {
  const holders = party().filter((other) => other !== player() || other === member).filter(onItsSide);
  if(holders.some((other) => other.getHasSpell(greater))) return { power: greater, amount: 2 * sign };
  if(holders.some((other) => other.getHasSpell(lesser))) return { power: lesser, amount: sign };
  return { power: 0, amount: 0 };
}

/** Crush Opposition in the target's party makes its members harder to hit. */
export function getCrushOppositionBonus(target?: Creature): PowerBonus {
  if(!isTSL() || !target || !party().includes(target)) return { power: 0, amount: 0 };
  return bestPartyPower(target, CRUSH_OPPOSITION_III, CRUSH_OPPOSITION_VI, -1, (creature) => creature.getGoodEvil() <= DARK_SIDE_MAX);
}

/** Inspire Followers in the attacker's party helps its members hit. */
export function getInspireFollowersBonus(attacker: Creature): PowerBonus {
  if(!isTSL() || !party().includes(attacker)) return { power: 0, amount: 0 };
  return bestPartyPower(attacker, INSPIRE_FOLLOWERS_III, INSPIRE_FOLLOWERS_VI, 1, (creature) => creature.getGoodEvil() >= LIGHT_SIDE_MIN);
}

/** Dual Strike: +2 a rank when somebody else in the party is after the same target. */
export function getDualStrikeBonus(attacker: Creature, target?: unknown): number {
  if(!isTSL() || !target) return 0;
  const ranks = DUAL_STRIKES.filter((feat) => attacker.getHasFeat(feat));
  if(!ranks.length) return 0;
  // The first rank by itself does nothing outside the party.
  if(ranks.length === 1 && ranks[0] === CombatFeatType.DUAL_STRIKE && !party().includes(attacker)) return 0;
  const helped = party().some((other) => other !== attacker && other.combatData?.lastAttemptedAttackTarget === target);
  return helped ? ranks.length * 2 : 0;
}

/** Companions fight better, or worse, with the player's Charisma. */
export function getPlayerCharismaBonus(attacker: Creature): number {
  const leader = player();
  if(!isTSL() || !leader || attacker === leader) return 0;
  if(!party().includes(attacker) || !party().includes(leader)) return 0;
  return modifier(leader.getCHA());
}

/**
 * Strength's part of a hit. TSL halves a bonus for the off hand, blasters
 * included, and adds half again when a melee weapon is used alone.
 */
export function getStrengthDamage(attacker: Creature, strength: number, ranged: boolean, offHand: boolean): number {
  if(!isTSL()) return ranged ? 0 : strength;
  if(offHand) return strength > 0 ? Math.floor(strength / 2) : strength;
  if(ranged) return 0;
  const weapon = attacker.equipment?.RIGHTHAND;
  const wield = weapon?.getWeaponWield();
  const alone = !!weapon && !attacker.equipment?.LEFTHAND
    && (wield === WeaponWield.ONE_HANDED_SWORD || wield === WeaponWield.TWO_HANDED_SWORD);
  return alone && strength > 0 ? Math.floor(strength * 1.5) : strength;
}

const bestRank = (attacker: Creature, feats: CombatFeatType[]) =>
  feats.reduce((best, feat, i) => attacker.getHasFeat(feat) ? i + 1 : best, 0);

/** Damage TSL's Increased Combat Damage, Increased Melee Damage and Precise Shot feats add to every hit. */
export function getTrainedDamageBonus(attacker: Creature, ranged: boolean): number {
  if(!isTSL()) return 0;
  const { INCREASE_COMBAT_DAMAGE_I: combat, INCREASE_MELEE_DAMAGE_I: melee } = CombatFeatType;
  let rank = bestRank(attacker, [combat, combat + 1, combat + 2]);
  if(!ranged) rank = Math.max(rank, bestRank(attacker, [melee, melee + 1, melee + 2]));
  const precise = ranged ? PRECISE_SHOTS.find(([feat]) => attacker.getHasFeat(feat))?.[1] ?? 0 : 0;
  return rank * 2 + precise;
}

/** Four-sided dice TSL's Echani Strike and Unarmed Specialist feats add to bare hands. */
export function getUnarmedFeatDice(attacker: Creature): number[] {
  if(!isTSL()) return [];
  return [ECHANI_STRIKES, UNARMED_SPECIALIST].map((feats) => bestRank(attacker, feats)).filter((dice) => dice > 0);
}

/** TSL's Targeting feats: +1 to +10 to hit with a ranged weapon. */
export function getTargetingFeat(attacker: Creature): CombatFeatType | undefined {
  if(!isTSL()) return undefined;
  for(let feat = CombatFeatType.XXXX_TARGETING_10; feat >= CombatFeatType.TARGETING_1; feat--){
    if(attacker.getHasFeat(feat)) return feat;
  }
  return undefined;
}

/** Damage a hit gains from TSL's feats, the Makashi form and Fury. */
export function getFeatDamageBonus(attacker: Creature, attackType: number, ranged: boolean, lightsaber: boolean): number {
  if(!isTSL()) return 0;
  let bonus = getTrainedDamageBonus(attacker, ranged);
  bonus += Math.max(0, attacker.furyKills ?? 0);
  if(lightsaber && attacker.getCurrentForm() === MAKASHI) bonus += 3;
  if(UNARMED_ATTACKS.includes(attackType)){
    for(const dice of getUnarmedFeatDice(attacker)) bonus += Dice.roll(dice, DiceType.d4);
  }
  return bonus;
}

/** An attack that kills adds one to the damage for the rest of the Fury, up to six. */
export function countFuryKill(attacker: Creature, target: { getHP?: () => number } | undefined, damage: number): void {
  if(attacker.furyKills === undefined || attacker.furyKills >= MAX_FURY_KILLS) return;
  if(target?.getHP && damage >= target.getHP()) attacker.furyKills++;
}
