import type { PlayerEntry } from "@engine/multiplayer/wire/messages";
import { GameState } from "@engine/runtime/GameState";

/** Looks up who is who in a conversation, from the list of players everyone has. */
export function conversationTable(players: () => readonly PlayerEntry[], self: () => number, now: () => number) {
  return {
    self,
    now,
    nameOf(playerId: number): string {
      const player = players().find((p) => p.id === playerId);
      const creature = player?.creatureId ? GameState.PartyManager.party.find((c) => c?.id === player.creatureId) : undefined;
      // The game reads <...> in its text as a token to fill in.
      return (creature?.getName() || player?.name || 'Someone').replace(/[<>]/g, '');
    },
  };
}
