import type { Item } from "@engine/module/Item";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { isPlaceable } from "@engine/module/guards/isPlaceable";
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

/** The lockers of each guest's hero in the area, by object id. */
let lockers = new Map<number, OwnLocker[]>();

export const areaName = (): string => GameState.module?.filename?.toLowerCase() ?? '';

export function setLockers(creature: { id: number }, own: OwnLocker[]): void {
  lockers.set(creature.id, own);
}

export function forgetLockers(): void {
  lockers = new Map();
}

const lockerIn = (own: readonly OwnLocker[] | undefined, container: GameObject): OwnLocker | undefined =>
  own?.find(({ area, tag }) => area === areaName() && tag === container.getTag().toLowerCase());

/** What this player finds in the container; undefined when they see the same in it as everyone else. */
export function ownContents(own: readonly OwnLocker[] | undefined, container: GameObject): Bag | undefined {
  return lockerIn(own, container)?.things;
}

/**
 * A script moves something from a creature into a container. What it takes from
 * a guest's hero stays that guest's, and only they find it there. Returns false
 * for everything else, which goes in for everyone.
 */
export function stow(from: GameObject | undefined, item: Item, container: GameObject): boolean {
  const own = from && lockers.get(from.id);
  if(!own || item.plot || !isPlaceable(container)) return false;
  let locker = lockerIn(own, container);
  if(!locker) own.push(locker = { area: areaName(), tag: container.getTag().toLowerCase(), things: [] });
  locker.things.push(item);
  return true;
}
