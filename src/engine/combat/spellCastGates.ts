import type { Creature } from "@engine/module/creature/Creature";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";
import { canTargetItemCastByPerception } from "@engine/combat/itemPropertyUses";
import { droidConfusionFeat } from "@engine/menu/confusionPowers";

/**
 * cast-spell action / AddCastSpellActions spell gates.
 *
 * @file spellCastGates.ts
 */

/** TSL powers that can be used without leaving stealth. */
const STEALTHY_POWERS = [181, 182, 184, 200, 201, 269];
const ACTIVITY_STEALTH = 1;

export function isStealthyPower(spellId: number): boolean {
  return STEALTHY_POWERS.includes(spellId);
}

/** Casting any power, friendly or not, ends stealth and the other modes. */
export function endActivitiesForCast(caster: Creature, spellId: number): void {
  const locked = caster.activityLocked;
  if(GameState.GameKey === GameEngineType.TSL && isStealthyPower(spellId)){
    caster.activityLocked |= ACTIVITY_STEALTH;
  }
  caster.activityManager(1);
  caster.activityLocked = locked;
}

/**
 * Non-cheat casts require the spell id to be known on the caster. TSL's droid
 * confusion powers come from a feat and are never learned as powers.
 */
export function passesSpellKnownGate(
  caster: (Pick<Creature, 'getHasSpell'> & Partial<Pick<Creature, 'getHasFeat'>>) | undefined,
  spellId: number
): boolean {
  if(!caster || typeof caster.getHasSpell !== 'function') return true;
  const id = spellId | 0;
  if(id < 0) return true;
  if(caster.getHasSpell(id)) return true;
  const feat = droidConfusionFeat(id);
  return feat !== undefined && !!caster.getHasFeat?.(feat);
}

/**
 * AddCastSpellActions visibility gate — same bit rules as ItemCastSpell
 * (non-party creatures).
 */
export function canTargetSpellCastByPerception(
  perceptionFlags: number | undefined,
  opts: { isPartyOrPlayerUI?: boolean; isSelf?: boolean } = {}
): boolean {
  return canTargetItemCastByPerception(perceptionFlags, opts);
}

/**
 * Whether the hostile action menu should offer CounterSpell for this target.
 * GetTargetActions: mid-cast (SpellCastRound / live SpellCastInstance).
 */
export function shouldShowCounterSpellAction(opts: {
  restricted?: boolean;
  isSelf?: boolean;
  targetDead?: boolean;
  hasActiveSpellCast?: boolean;
  spellCastRound?: boolean;
}): boolean {
  if(opts.restricted) return false;
  if(opts.isSelf) return false;
  if(opts.targetDead) return false;
  return !!(opts.hasActiveSpellCast || opts.spellCastRound);
}
