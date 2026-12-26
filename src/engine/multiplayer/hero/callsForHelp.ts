import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { guestLeaderOf } from "@engine/multiplayer/hero/followers";
import { isGuestsOwn, isMultiplayerHost } from "@engine/multiplayer/multiplayerRole";
import { GameState } from "@engine/runtime/GameState";

/** Metres between two players from which their companions no longer run to each other's fights. */
const HELP_RANGE = 30;

/**
 * The party calls for help over any distance, as the original never splits it up.
 * When players are apart, everyone stays with the one they follow.
 */
export function isTooFarToHelp(listener: Creature, caller: GameObject): boolean {
  if(!isMultiplayerHost() || !(isGuestsOwn(listener) || isGuestsOwn(caller))) return false;
  const { party } = GameState.PartyManager;
  const leader = guestLeaderOf(listener) ?? party[0];
  return !!leader && party.includes(caller as Creature) && leader.position.distanceToSquared(caller.position) > HELP_RANGE ** 2;
}
