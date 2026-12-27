import type { Item } from "@engine/module/Item";
import { isPrivateItem } from "@engine/multiplayer/private-talks/privateThings";
import { GameState } from "@engine/runtime/GameState";

/**
 * Each guest carries their own things and credits. The host's are the game's
 * usual inventory and credits, and that inventory also holds the story items,
 * which everyone sees. While something is done for a guest, both are swapped
 * for the guest's, so the rest of the game needs to know nothing about it.
 */
export interface Bag {
  items: Item[];
  /** Undefined in a game from before players had credits of their own, until they are shared out. */
  credits?: number;
}

let owners: ReadonlyMap<number, Bag> = new Map();
/** The guest's bag that stands in for the inventory right now, with the host's bag and credits put aside. */
let open: { bag: Bag; shown: Item[]; main: Item[]; mainCredits: number } | undefined;

/** Says whose bag each creature uses, by object id. Everyone else uses the host's. */
export function setBagOwners(next: ReadonlyMap<number, Bag>): void {
  owners = next;
}

export function bagOf(creature: { id: number } | undefined): Bag | undefined {
  if(standingInFor && creature && creature === GameState.PartyManager.Player) return standingInFor;
  return creature && owners.get(creature.id);
}

/**
 * The host's character does the talking in a conversation that a guest started.
 * Scripts of that conversation then pay from, and give to, the guest's bag.
 */
let standingInFor: Bag | undefined;

/** The guest's bag that counts as the host's character's, for work that is finished later. */
export function stoodInFor(): Bag | undefined {
  return standingInFor;
}

/** Does `work` with this bag as the one of the host's character; their own when undefined. `work` must not wait for anything. */
export function withStandIn<T>(bag: Bag | undefined, work: () => T): T {
  const before = standingInFor;
  standingInFor = bag;
  try{
    return work();
  }finally{
    standingInFor = before;
  }
}

/** The guest's bag in use, for work that is finished later. */
export function openBag(): Bag | undefined {
  return open?.bag;
}

/** The host's bag, even while a guest's is in use. */
export function mainBag(): Item[] {
  return open?.main ?? GameState.InventoryManager.inventory;
}

/** The host's credits, even while a guest's are in use. */
export function mainCredits(): number {
  return open?.mainCredits ?? GameState.PartyManager.Gold;
}

/** Everyone's, unless a mod gives each player their own of it. */
const isStoryItem = (item: Item): boolean => !!item.plot && !isPrivateItem(item.getTag());

function putAway(): void {
  if(!open) return;
  const { bag, shown, main, mainCredits: credits } = open;
  open = undefined;
  GameState.InventoryManager.inventory = main;
  bag.credits = GameState.PartyManager.Gold;
  GameState.PartyManager.Gold = credits;
  const story = shown.filter(isStoryItem);
  bag.items.splice(0, bag.items.length, ...shown.filter((item) => !isStoryItem(item)));
  const kept = main.filter((item) => !isStoryItem(item) || story.includes(item));
  main.splice(0, main.length, ...kept, ...story.filter((item) => !kept.includes(item)));
}

function take(bag: Bag | undefined): void {
  if(!bag) return;
  const main = GameState.InventoryManager.inventory;
  const shown = [...bag.items, ...main.filter(isStoryItem)];
  open = { bag, shown, main, mainCredits: GameState.PartyManager.Gold };
  GameState.InventoryManager.inventory = shown;
  GameState.PartyManager.Gold = bag.credits ?? 0;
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
export function carriedBy(creature: { id: number }): Item[] {
  const bag = bagOf(creature);
  if(!owners.size || bag === open?.bag) return GameState.InventoryManager.inventory;
  return bag ? [...bag.items, ...mainBag().filter(isStoryItem)] : mainBag();
}

/** The credits a creature of the party can spend. */
export function creditsOf(creature: { id: number }): number {
  const bag = bagOf(creature);
  if(!bag) return mainCredits();
  return bag === open?.bag ? GameState.PartyManager.Gold : bag.credits ?? 0;
}

/** Every bag but the one in use. Story items are always in the one in use. */
function otherBags(): Item[][] {
  const bags = [...new Set(owners.values())].filter((bag) => bag !== open?.bag).map((bag) => bag.items);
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
  const bag = isShown ? open?.bag.items : otherBags().find((b) => b !== open?.main && b.includes(item));
  return bag && [...owners].find(([, b]) => b.items === bag)?.[0];
}

/** The bag this item is in, whoever carries it. */
export function bagHolding(item: Item): Item[] | undefined {
  const { inventory } = GameState.InventoryManager;
  if(inventory.includes(item)) return inventory;
  return carriedElsewhere().includes(item) ? otherBags().find((bag) => bag.includes(item)) : undefined;
}
