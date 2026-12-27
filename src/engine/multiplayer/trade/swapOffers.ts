import type { Item } from "@engine/module/Item";
import { withBag } from "@engine/multiplayer/bags/guestBags";
import type { Bag } from "@engine/multiplayer/bags/guestBags";
import type { Offer } from "@engine/multiplayer/trade/tradeTypes";
import { GameState } from "@engine/runtime/GameState";

export interface TradeSide {
  /** The host's when undefined. */
  bag: Bag | undefined;
  offer: Offer;
}

/** Whether an item can change hands. Everyone shares story items, and some belong to one player alone. */
export const isTradeable = (item: Item): boolean => !item.plot;

/** The part of the offer that the player still has. */
export function whatIsLeft({ bag, offer }: TradeSide): Offer {
  return withBag(bag, () => {
    const { inventory } = GameState.InventoryManager;
    const seen = new Set<number>();
    const items = offer.items.flatMap(({ id, count }) => {
      const item = inventory.find((it: Item) => it.id === id);
      if(!item || !isTradeable(item) || seen.has(id)) return [];
      seen.add(id);
      const left = Math.min(count, item.getStackSize());
      return left > 0 ? [{ id, count: left }] : [];
    });
    return { items, credits: Math.min(offer.credits, GameState.PartyManager.Gold) };
  });
}

/** How to put a bag back as it is now. */
function remember(bag: Bag | undefined): () => void {
  const { items, stacks, gold } = withBag(bag, () => {
    const items = [...GameState.InventoryManager.inventory] as Item[];
    return { items, stacks: items.map((item) => item.getStackSize()), gold: GameState.PartyManager.Gold };
  });
  return () => withBag(bag, () => {
    const { inventory } = GameState.InventoryManager;
    inventory.splice(0, inventory.length, ...items);
    items.forEach((item, i) => { item.setStackSize(stacks[i]); });
    GameState.PartyManager.Gold = gold;
  });
}

/** Takes the offer out of the bag. */
function takeOut({ bag, offer }: TradeSide): Item[] {
  return withBag(bag, () => {
    const { inventory } = GameState.InventoryManager;
    const taken = offer.items.map(({ id, count }) => {
      const item = inventory.find((it: Item) => it.id === id) as Item;
      if(count >= item.getStackSize()){
        // As it is, with everything fitted to it.
        inventory.splice(inventory.indexOf(item), 1);
        return item;
      }
      const part = item.clone();
      part.setStackSize(count);
      item.setStackSize(item.getStackSize() - count);
      return part;
    });
    if(offer.credits) GameState.PartyManager.AddGold(-offer.credits);
    return taken;
  });
}

function putIn(bag: Bag | undefined, items: readonly Item[], credits: number): void {
  withBag(bag, () => {
    for(const item of items) GameState.InventoryManager.acquireItem(item);
    if(credits) GameState.PartyManager.AddGold(credits);
  });
}

/** Both offers change hands at once. If anything goes wrong, neither does and the error is thrown on. Check them with `whatIsLeft` first. */
export function swapOffers(a: TradeSide, b: TradeSide): void {
  const putBack = [remember(a.bag), remember(b.bag)];
  try{
    const fromA = takeOut(a);
    const fromB = takeOut(b);
    putIn(b.bag, fromA, a.offer.credits);
    putIn(a.bag, fromB, b.offer.credits);
  }catch(e){
    for(const undo of putBack) undo();
    throw e;
  }
}
