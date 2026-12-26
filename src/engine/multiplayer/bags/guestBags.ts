import type { Item } from "@engine/module/Item";
import { isPrivateItem } from "@engine/multiplayer/private-talks/privateThings";
import { GameState } from "@engine/runtime/GameState";

/**
 * Each guest carries their own things. The host's bag is the game's usual
 * inventory, and also holds the story items, which everyone sees. While
 * something is done for a guest, that inventory is swapped for the guest's bag
 * and the story items, so the rest of the game needs to know nothing about it.
 */
export type Bag = Item[];

let owners: ReadonlyMap<number, Bag> = new Map();
/** The guest's bag that stands in for the inventory right now, with the host's bag put aside. */
let open: { bag: Bag; shown: Bag; main: Bag } | undefined;

/** Says whose bag each creature uses, by object id. Everyone else uses the host's. */
export function setBagOwners(next: ReadonlyMap<number, Bag>): void {
  owners = next;
}

export function bagOf(creature: { id: number } | undefined): Bag | undefined {
  return creature && owners.get(creature.id);
}

/** The guest's bag in use, for work that is finished later. */
export function openBag(): Bag | undefined {
  return open?.bag;
}

/** The host's bag, even while a guest's is in use. */
export function mainBag(): Bag {
  return open?.main ?? GameState.InventoryManager.inventory;
}

/** Everyone's, unless a mod gives each player their own of it. */
const isStoryItem = (item: Item): boolean => !!item.plot && !isPrivateItem(item.getTag());

function putAway(): void {
  if(!open) return;
  const { bag, shown, main } = open;
  open = undefined;
  GameState.InventoryManager.inventory = main;
  const story = shown.filter(isStoryItem);
  bag.splice(0, bag.length, ...shown.filter((item) => !isStoryItem(item)));
  const kept = main.filter((item) => !isStoryItem(item) || story.includes(item));
  main.splice(0, main.length, ...kept, ...story.filter((item) => !kept.includes(item)));
}

function take(bag: Bag | undefined): void {
  if(!bag) return;
  const main = GameState.InventoryManager.inventory;
  const shown = [...bag, ...main.filter(isStoryItem)];
  open = { bag, shown, main };
  GameState.InventoryManager.inventory = shown;
}

/** Does `work` with this bag as the inventory; the host's when undefined. `work` must not wait for anything. */
export function withBag<T>(bag: Bag | undefined, work: () => T): T {
  const before = open?.bag;
  if(bag === before) return work();
  putAway();
  take(bag);
  try{
    return work();
  }finally{
    putAway();
    take(before);
  }
}

export function withBagOf<T>(creature: { id: number } | undefined, work: () => T): T {
  return owners.size || open ? withBag(bagOf(creature), work) : work();
}

/** What a creature of the party has to hand. */
export function carriedBy(creature: { id: number }): Bag {
  const bag = bagOf(creature);
  if(!owners.size || bag === open?.bag) return GameState.InventoryManager.inventory;
  return bag ? [...bag, ...mainBag().filter(isStoryItem)] : mainBag();
}

/** Every bag but the one in use. Story items are always in the one in use. */
function otherBags(): Bag[] {
  const bags = [...new Set(owners.values())].filter((bag) => bag !== open?.bag);
  return open ? [open.main, ...bags] : bags;
}

/** What the other players carry. */
export function carriedElsewhere(): Item[] {
  if(!owners.size && !open) return [];
  return otherBags().flatMap((bag) => open && bag === open.main ? bag.filter((item) => !isStoryItem(item)) : bag);
}

/** The creature with this item in its own bag, by object id; undefined when it is in the host's or in none. */
export function carrierOf(item: Item): number | undefined {
  const isShown = !!open && !isStoryItem(item) && open.shown.includes(item);
  const bag = isShown ? open?.bag : otherBags().find((b) => b !== open?.main && b.includes(item));
  return bag && [...owners].find(([, b]) => b === bag)?.[0];
}

/** The bag this item is in, whoever carries it. */
export function bagHolding(item: Item): Bag | undefined {
  const { inventory } = GameState.InventoryManager;
  if(inventory.includes(item)) return inventory;
  return carriedElsewhere().includes(item) ? otherBags().find((bag) => bag.includes(item)) : undefined;
}
