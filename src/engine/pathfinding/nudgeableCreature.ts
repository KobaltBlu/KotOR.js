import type { Creature } from "@engine/module/creature/Creature";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { isConversationActive } from "@engine/nwscript/startConversation";
import { GameState } from "@engine/runtime/GameState";

/**
 * Whether a walking creature may push another out of its way
 * (nudgeFriendlyCreatures) or has to treat it as an obstacle.
 *
 * Nobody pushes anyone in K1. In TSL only the leader does, and only its own
 * companions and puppets, so they can't shut it in, and not while a
 * conversation is going on.
 *
 * @file nudgeableCreature.ts
 */

function isInParty(creature: Creature): boolean {
  if(creature.isPartyMember?.()) return true;
  return (GameState.PartyManager?.party?.indexOf(creature) ?? -1) >= 0;
}

/**
 * @param self the walking creature
 * @param other the creature in its way
 */
export function isCreatureNudgeable(
  self: Creature | undefined,
  other: Creature | undefined
): boolean {
  if(!self || !other || self === other || other.isDead?.()) return false;
  if(GameState.GameKey !== GameEngineType.TSL) return false;
  if(GameState.PartyManager?.party?.[0] !== self) return false;
  if(isConversationActive()) return false;
  return isInParty(other) || other.isPuppet === true;
}
