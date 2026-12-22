import type { Creature } from "@engine/module/creature/Creature";
import { canTargetItemCastByPerception } from "@engine/combat/itemPropertyUses";

/**
 * cast-spell action / AddCastSpellActions spell gates.
 *
 * @file spellCastGates.ts
 */

/**
 * Non-cheat casts require the spell id to be known on the caster.
 */
export function passesSpellKnownGate(
  caster: Pick<Creature, 'getHasSpell'> | undefined,
  spellId: number
): boolean {
  if(!caster || typeof caster.getHasSpell !== 'function') return true;
  const id = spellId | 0;
  if(id < 0) return true;
  return !!caster.getHasSpell(id);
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
