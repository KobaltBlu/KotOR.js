import { WeaponWield } from "@core/enums/combat/WeaponWield";
import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";

import { isCreature } from "@engine/module/guards/isCreature";

/**
 * melee duel / choreography helpers —
 * ResolveChoreographedState,
 * ResolveEngagedState,
 * ResolveMasterState.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file combatDueling.ts
 */

function asCreature(obj: GameObject | undefined): Creature | undefined {
  if(!obj || !isCreature(obj)){
    return undefined;
  }
  return obj as Creature;
}

/**
 * MainHand weapon eligible for choreographed melee:
 * present, not ranged, not stun baton, not wield 8 (unused in K1 baseitems).
 */
export function isChoreographedMeleeWeapon(creature: Creature | undefined): boolean {
  if(!creature) return false;
  const weapon = creature.equipment?.RIGHTHAND;
  if(!weapon) return false;
  if(weapon.isRangedWeapon?.()) return false;
  const wield = weapon.getWeaponWield?.() ?? WeaponWield.INVALID;
  if(wield === WeaponWield.STUN_BATON) return false;
  if((wield as number) === 8) return false;
  return true;
}

/**
 * ResolveChoreographedState
 * both combatants have choreographed melee weapons.
 * Used for Desired/MaxAttackRange and ATTACK_DUELING anim preview.
 */
export function resolveChoreographedState(
  attacker: Creature,
  target: GameObject
): boolean {
  const targetCreature = asCreature(target);
  if(!targetCreature) return false;
  if(isUnarmedDuelist(attacker)) return isUnarmedDuelist(targetCreature);
  if(!isChoreographedMeleeWeapon(attacker)) return false;
  return isChoreographedMeleeWeapon(targetCreature);
}

/** TSL feat that lets two empty-handed fighters trade duel blows. */
export const FEAT_UNARMED_DUEL = 207;

/**
 * TSL only: no MainHand weapon and the unarmed duel feat. K1 never duels
 * unarmed.
 */
export function isUnarmedDuelist(creature: Creature | undefined): boolean {
  if(!creature || GameState.GameKey != GameEngineType.TSL) return false;
  if(creature.equipment?.RIGHTHAND) return false;
  return !!creature.getHasFeat?.(FEAT_UNARMED_DUEL);
}

/**
 * appearance MODELTYPE S/L check (IsCreature).
 * Used when selecting ATTACK_DUELING while already engaged.
 */
export function isOdysseyDuelCreature(creature: Creature | undefined): boolean {
  if(!creature) return false;
  const mt = String(creature.getAppearance?.()?.modeltype ?? creature.creatureAppearance?.modeltype ?? '');
  const c = mt.charAt(0);
  return c === 'S' || c === 'L' || c === 's' || c === 'l';
}

/**
 * Party-leader focus gate: last-spell and attempted-attack must be empty or us.
 */
function partyLeaderFocusAllowsEngaged(
  attacker: Creature,
  lastSpell: GameObject | undefined,
  attempted: GameObject | undefined
): boolean {
  const spellOk = !lastSpell || lastSpell === attacker;
  const attemptedOk = !attempted || attempted === attacker;
  return spellOk && attemptedOk;
}

/**
 * ResolveEngagedState
 * whether this attack should sync as an engaged duel round with target.
 */
export function resolveEngagedState(
  attacker: Creature,
  target: GameObject
): boolean {
  const targetCreature = asCreature(target);
  if(!targetCreature) return false;

  const targetRound = targetCreature.combatRound;
  const targetLastAttack = targetCreature.combatData?.lastAttackTarget;
  const targetLastSpell = targetCreature.combatData?.lastSpellTarget;
  const targetAttempted = targetCreature.combatData?.lastAttemptedAttackTarget;
  const noAttackTarget = !targetLastAttack;
  const roundStarted = !!targetRound?.roundStarted;

  let engaged = false;
  if(!roundStarted && noAttackTarget){
    engaged = true;
  }
  if(targetLastAttack === attacker || targetLastSpell === attacker){
    engaged = true;
  }
  if(roundStarted && noAttackTarget){
    engaged = true;
  }

  // Party leader as target — GetCharacter(0) special case:
  // third-party last-attack clears; otherwise keep only when last-spell and
  // attempted-attack are empty or point at this attacker.
  const partyLeader = GameState.PartyManager?.party?.[0];
  if(partyLeader && targetCreature === partyLeader){
    if(noAttackTarget){
      if(!targetLastSpell){
        engaged = false;
      }
      if(!partyLeaderFocusAllowsEngaged(attacker, targetLastSpell, targetAttempted)){
        engaged = false;
      }
    }else if(targetLastAttack === attacker){
      if(!partyLeaderFocusAllowsEngaged(attacker, targetLastSpell, targetAttempted)){
        engaged = false;
      }
    }else{
      engaged = false;
    }
  }

  if(typeof targetCreature.isDebilitated === 'function' && targetCreature.isDebilitated()){
    return false;
  }

  return engaged;
}

/**
 * ResolveMasterState
 * who drives the engaged duel (party members always master).
 */
export function resolveMasterState(
  attacker: Creature,
  target: GameObject,
  engaged: boolean
): boolean {
  if(!engaged) return false;

  const targetCreature = asCreature(target);
  if(!targetCreature) return false;

  // Party members always drive the duel.
  if(typeof attacker.isPartyMember === 'function' && attacker.isPartyMember()){
    return true;
  }
  if(GameState.PartyManager?.party?.indexOf(attacker) >= 0){
    return true;
  }

  // Deadlock guard (not in the game): if the target is already
  // driving this exact pair as master, yield so both sides do not infinitePause.
  const targetRound = targetCreature.combatRound;
  if(targetRound?.engaged && targetRound?.master && targetRound?.duelPartner === attacker){
    return false;
  }

  const targetLastAttack = targetCreature.combatData?.lastAttackTarget;
  let master = !targetLastAttack;
  if(targetLastAttack === attacker && !targetCreature.combatRound?.master){
    master = true;
  }
  return master;
}

/**
 * An engaged slave's swing also holds its master's round for the swing's
 * length, in both games. Without it the master's round can run out and
 * restart the slave's round before the slave's hit lands, losing the hit.
 */
export function pauseDuelMasterForSlaveSwing(
  slave: GameObject,
  master: GameObject,
  pauseMs: number
): void {
  const round = asCreature(master)?.combatRound;
  if(!round) return;
  round.pauseRound(slave, pauseMs);
}

export type DuelRoundFlags = {
  choreographed: boolean;
  engaged: boolean;
  master: boolean;
  useDuelingAnim: boolean;
};

/**
 * Resolve all duel flags for one PhysicalAttacks tick (order).
 */
export function resolveDuelRoundFlags(
  attacker: Creature,
  target: GameObject
): DuelRoundFlags {
  const choreographed = resolveChoreographedState(attacker, target);
  const engaged = resolveEngagedState(attacker, target);
  const master = resolveMasterState(attacker, target, engaged);

  let useDuelingAnim = choreographed;
  if(!engaged){
    useDuelingAnim = false;
  }else if(
    isOdysseyDuelCreature(attacker) ||
    isOdysseyDuelCreature(asCreature(target))
  ){
    useDuelingAnim = true;
  }else if(choreographed){
    useDuelingAnim = true;
  }

  return { choreographed, engaged, master, useDuelingAnim };
}

/**
 * Melee attack clip when the fight involves an appearance MODELTYPE S/L
 * creature (beasts like kath hounds, kinrath, cannoks). Those models carry
 * only claw clips, so neither side plays the c*aN duel set:
 *
 * - The creature itself plays g0a1/g0a2, or m0a1/m0a2 in an engaged round
 *   when its model has m0a1. Feats never change it.
 * - Anyone fighting it in an engaged round, without a feat, plays the
 *   creature-fight set for their weapon: g1aN (stun baton), m2aN / m3aN /
 *   m4aN (one-handed, two-handed, dual) or g8aN (unarmed; m10aN for TSL's trained unarmed fighters).
 *
 * Returns undefined when this rule does not pick the clip.
 * `random` stands in for the 50/50 choice between the two variants.
 */
export function resolveCreatureCombatMeleeAnimation(
  attacker: Creature,
  target: GameObject | undefined,
  options: {
    dueling: boolean;
    weaponDigit: number;
    hasFeat: boolean;
    hasAnimation: (name: string) => boolean;
    random?: () => number;
  }
): string | undefined {
  const attackerIsCreature = isOdysseyDuelCreature(attacker);
  const inCreatureCombat = attackerIsCreature || isOdysseyDuelCreature(asCreature(target));
  if(!inCreatureCombat) return undefined;

  const variant = (options.random ?? Math.random)() < 0.5 ? 1 : 2;

  if(attackerIsCreature){
    if(options.dueling && options.hasAnimation('m0a1')){
      return `m0a${variant}`;
    }
    return `g0a${variant}`;
  }

  if(!options.dueling || options.hasFeat) return undefined;
  switch(options.weaponDigit){
    case 1: return `g1a${variant}`;
    case 2: return `m2a${variant}`;
    case 3: return `m3a${variant}`;
    case 4: return `m4a${variant}`;
    case 8: return isUnarmedDuelist(attacker) ? `m10a${variant}` : `g8a${variant}`;
    default: return undefined;
  }
}
