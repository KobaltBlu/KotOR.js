import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Bag } from "@engine/multiplayer/bags/guestBags";
import { GameState } from "@engine/runtime/GameState";

/** The cells of the Leviathan, where everything the party has is taken from them and locked away. */
export const PRISON_AREA = 'lev_m40aa';
export const PRISON_LOCKER = 'lev40_ptylocker';

/** Where the extra file keeps these, for each hero. */
export const LOCKERS_FIELD = 'Lockers';

/** One player's own things in a container that holds something else for everyone else. */
export interface OwnLocker {
  area: string;
  /** The container's, in lower case. */
  tag: string;
  things: Bag;
}

export const areaName = (): string => GameState.module?.filename?.toLowerCase() ?? '';

/** What this player finds in the container; undefined when they see the same in it as everyone else. */
export function ownContents(own: readonly OwnLocker[] | undefined, container: GameObject): Bag | undefined {
  return own?.find(({ area, tag }) => area === areaName() && tag === container.getTag().toLowerCase())?.things;
}
