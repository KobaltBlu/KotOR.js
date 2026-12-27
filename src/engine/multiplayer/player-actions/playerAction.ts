import { list, struct, text, u32 } from "@engine/multiplayer/wire/codec";
import type { CodecValue } from "@engine/multiplayer/wire/codec";

const action = struct({
  id: text(32), name: text(64), icon: text(16),
  /** Why it can't be done now; empty when it can. */
  obstacle: text(128),
});

/** What one player can do with each of the others, whose characters are given by object id. */
export const PLAYER_ACTIONS = struct({ players: list(struct({ characters: list(u32, 8), actions: list(action, 32) }), 16) });

export type PlayerAction = CodecValue<typeof action>;
export type PlayerActions = CodecValue<typeof PLAYER_ACTIONS>;

/** What is on offer when this character is the target. Undefined for anyone who isn't another player's. */
export function actionsOn(actions: PlayerActions | undefined, creature: { id: number }): PlayerAction[] | undefined {
  return actions?.players.find(({ characters }) => characters.includes(creature.id))?.actions;
}
