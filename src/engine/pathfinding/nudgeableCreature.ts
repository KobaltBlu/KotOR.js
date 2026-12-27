import type { Creature } from "@engine/module/creature/Creature";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";

/**
 * Whether a walking creature may push another out of its way
 * (nudgeFriendlyCreatures) or has to treat it as an obstacle.
 *
 * - Anyone the player doesn't control, companions included, may push an idle
 *   friend that isn't in the party or fighting.
 * - The leader pushes nobody in K1; in TSL it pushes its own companions and
 *   puppets, so they can't shut it in.
 *
 * @file nudgeableCreature.ts
 */

function isInParty(creature: Creature): boolean {
  if(creature.isPartyMember?.()) return true;
  return (GameState.PartyManager?.party?.indexOf(creature) ?? -1) >= 0;
}

/** TSL's leader and one of its own. */
export function isLeaderPushingParty(self: Creature | undefined, other: Creature | undefined): boolean {
  if(!self || !other || self === other || other.isDead?.()) return false;
  if(GameState.GameKey !== GameEngineType.TSL) return false;
  if(GameState.PartyManager?.party?.[0] !== self) return false;
  return isInParty(other) || other.isPuppet === true;
}

/**
 * @param self the walking creature
 * @param other the creature in its way
 */
export function isCreatureNudgeable(
  self: Creature | undefined,
  other: Creature | undefined
): boolean {
  if(!self || !other || self === other) return false;
  if(other.isDead?.()) return false;
  if(isLeaderPushingParty(self, other)) return true;
  if(isInParty(other) || self === GameState.PartyManager?.getCurrentPlayer?.()) return false;
  if(!((self.getReputation?.(other) ?? 0) > 9)) return false;

  if(other.actionQueue && other.actionQueue.length > 0) return false;
  if(other.combatData?.combatState || other.combatRound?.roundPaused) return false;
  return true;
}
