import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Bag } from "@engine/multiplayer/bags/guestBags";
import { GameState } from "@engine/runtime/GameState";

/** Where the first game begins, with a footlocker it fills to suit the main character's class. */
export const START_AREA = 'end_m01aa';
/** The cells of the Leviathan, where everything the party has is taken from them and locked away. */
export const PRISON_AREA = 'lev_m40aa';

/**
 * The containers that hold a main character's own things, by area, in the
 * order of the story. Every player finds a set of their own in them.
 */
export const OWN_LOCKERS: ReadonlyMap<string, string> = new Map([
  [START_AREA, 'end_locker01'],
  [PRISON_AREA, 'lev40_ptylocker'],
]);

/** Where the extra file keeps what is left of a player's own set, and which area's it is. */
export const LOCKER_FIELD = 'Locker';
export const LOCKER_AREA_FIELD = 'LockerArea';

export interface OwnLocker {
  /** What it holds for one player. */
  things: Bag;
  area: string;
}

export const areaName = (): string => GameState.module?.filename?.toLowerCase() ?? '';

/** What this player finds in the container; undefined when they see the same in it as everyone else. */
export function ownContents(locker: OwnLocker | undefined, container: GameObject): Bag | undefined {
  if(!locker || locker.area !== areaName()) return undefined;
  return OWN_LOCKERS.get(locker.area) === container.getTag().toLowerCase() ? locker.things : undefined;
}
