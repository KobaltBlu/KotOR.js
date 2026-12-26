import type { Creature } from '@engine/module/creature/Creature';
import { GameState } from '@engine/runtime/GameState';

/**
 * Rules for destroying creatures.
 *
 * @file destroyProtection.ts
 */

/**
 * The player's character, current party members and creatures marked with
 * SetIsDestroyable(FALSE) are never destroyed by the destroy event.
 */
export function isProtectedFromDestroy(creature: Creature): boolean {
  if(!creature.isDestroyable) return true;
  if(creature.isPartyMember()) return true;
  const party = GameState.PartyManager;
  return !!party && (creature === party.Player || creature === party.party[0]);
}

/**
 * Destroying the character in control first passes control to another party
 * member. A companion then drops out of the party but stays where it stands.
 *
 * @returns true when a companion was dropped this way and must be kept
 */
export function handOverBeforeDestroy(creature: Creature): boolean {
  const party = GameState.PartyManager;
  if(!party || creature !== party.party[0]) return false;
  const next = party.party.findIndex((member, i) => i > 0 && !member.isDead());
  if(next < 0) return false;
  party.SwitchLeaderAtIndex(next);
  if(creature === party.Player) return false;
  return party.RemovePartyMemberCreature(creature, true);
}
