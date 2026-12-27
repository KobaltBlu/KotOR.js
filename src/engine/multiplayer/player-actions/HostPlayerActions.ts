import { OrderRefused } from "@engine/multiplayer/orders/OrderRefused";
import type { PlayerActions } from "@engine/multiplayer/player-actions/playerAction";
import { encodeShared, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedTopic } from "@engine/multiplayer/shared/SharedView";

/** Something a player can do with another player whose character they have as their target. */
export interface PlayerActionKind {
  id: string;
  name: string;
  icon: string;
  /** The number of the user-defined event with which a script asks for this. */
  event?: number;
  /** Why `from` can't do it with `to` now, or empty when they can. Undefined when it isn't even shown. */
  obstacle(from: number, to: number): string | undefined;
  act(from: number, to: number): void;
  /** Does it for a script, which may ask during a conversation; `act` when left out. */
  actForScript?(from: number, to: number): void;
}

interface Fellow {
  player: number;
  characters: number[];
}

/** On the host: decides what the players can do with each other. The others only show it. */
export class HostPlayerActions {
  constructor(private kinds: readonly PlayerActionKind[], private players: () => Fellow[]){}

  /** What this player sees over the others' characters, in this order. */
  listFor(from: number): PlayerActions {
    return {
      players: this.players().filter(({ player }) => player !== from).map(({ player, characters }) => ({
        characters,
        actions: this.kinds.flatMap(({ id, name, icon, obstacle }) => {
          const why = obstacle(from, player);
          return why === undefined ? [] : [{ id, name, icon, obstacle: why }];
        }),
      })),
    };
  }

  topicFor(from: number): SharedTopic {
    const actions = this.listFor(from);
    return { key: 'player-actions', kind: SharedEvent.PlayerActions, mark: JSON.stringify(actions), encode: () => encodeShared(SharedEvent.PlayerActions, actions) };
  }

  #playerOf(creature: number): number | undefined {
    return this.players().find(({ characters }) => characters.includes(creature))?.player;
  }

  take(from: number, creature: number, id: string): void {
    const to = this.#playerOf(creature);
    const kind = this.kinds.find((k) => k.id === id);
    if(to === undefined || to === from || !kind) throw new OrderRefused('That player isn\'t here');
    const why = kind.obstacle(from, to);
    if(why !== '') throw new OrderRefused(why || 'You can\'t do that now');
    kind.act(from, to);
  }

  /** A script signalled one player's character from another's. False when that is no request to do something with them. */
  signalled(from: number, to: number, event: number): boolean {
    const kind = this.kinds.find((k) => k.event === event);
    const [asker, asked] = [from, to].map((creature) => this.#playerOf(creature));
    if(!kind || asker === undefined || asked === undefined || asker === asked) return false;
    if(kind.actForScript) kind.actForScript(asker, asked);
    else kind.act(asker, asked);
    return true;
  }
}
