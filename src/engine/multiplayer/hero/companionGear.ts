import type { Item } from "@engine/module/Item";
import type { Placeable } from "@engine/module/Placeable";
import { areaName, OWN_LOCKERS, PRISON_AREA } from "@engine/multiplayer/hero/ownLocker";
import { GameState } from "@engine/runtime/GameState";

/**
 * Whoever escapes from the cells is robbed too, into the same locker as the
 * player. Their gear is the party's, so it is told apart from the player's own:
 * a guest's save keeps the first and leaves out the second.
 */
let gear = new WeakSet<Item>();
/** What was in the locker before a companion took the player's place. */
let players: WeakSet<Item> | undefined;
/** The locker these are about. Loading, or coming back to the area, makes another one with the same things in the same order. */
let watched: Placeable | undefined;
/** Where the companion's gear is in it. */
let places: number[] = [];
/** The locker of the game that is being left: the area runs on for a moment after the next one's save was read. */
let left: Placeable | undefined;

/** Where a save's extra file lists the places in the locker that hold a companion's gear. */
export const COMPANION_GEAR_FIELD = 'CompanionGear';

export const readPlaces = (text: string): number[] => text ? text.split(',').map(Number) : [];

function findLocker(): Placeable | undefined {
  if(areaName() !== PRISON_AREA) return undefined;
  return GameState.module.area?.placeables.find((p) => p.getTag().toLowerCase() === OWN_LOCKERS.get(PRISON_AREA));
}

function lockerItems(): Item[] | undefined {
  const locker = findLocker();
  if(!locker || locker === left) return undefined;
  const items = locker.inventory as Item[];
  if(locker !== watched){
    watched = locker;
    players = undefined;
    for(const place of places) if(items[place]) gear.add(items[place]);
  }
  return items;
}

const placesIn = (items: Item[]): number[] => items.flatMap((item, place) => gear.has(item) ? [place] : []);

/** Call every frame, so that what comes in with a companion is seen as theirs. */
export function watchLocker(isStandInLeading: boolean): void {
  const items = lockerItems();
  if(!items) return;
  if(!isStandInLeading) players = new WeakSet(items);
  else if(players) for(const item of items) if(!players.has(item)) gear.add(item);
  places = placesIn(items);
}

/** Where in the locker a companion's gear is. */
export function companionGearPlaces(): number[] {
  const items = lockerItems();
  return items ? placesIn(items) : places;
}

/** Another game begins, with a companion's gear in these places. */
export function forgetCompanionGear(known: number[] = []): void {
  gear = new WeakSet();
  players = undefined;
  watched = undefined;
  left = findLocker();
  places = [...known];
}
