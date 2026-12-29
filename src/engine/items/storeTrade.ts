import { notifyModuleItemAcquired, notifyModuleItemLost } from "@engine/actions/itemTransfer";
import type { Item } from "@engine/module/Item";
import type { Store } from "@engine/module/Store";
import { GameState } from "@engine/runtime/GameState";

/** BuySellFlag (+ InitializeStoreType). */
export enum StoreBuySellFlag {
  BUY_ONLY = 1,
  SELL_ONLY = 2,
  BUY_AND_SELL = 3,
}

/** What the party pays for one: the store's mark-up plus the script's bonus, on the item's value. */
export function storeBuyPrice(store: Store | undefined, item: Item, bonus = 0): number {
  return Math.max(0, Math.floor(((store?.markUp ?? 0) + (bonus | 0)) * item.getGoldPieceValue() / 100));
}

/** What the party gets for one. */
export function storeSellPrice(store: Store | undefined, item: Item, bonus = 0): number {
  return Math.max(0, Math.floor(((store?.markDown ?? 0) + (bonus | 0)) * item.getGoldPieceValue() / 100));
}

/** Moves one of `item` from the store to the party. False when the party can't pay. */
export function buyFromStore(store: Store, item: Item, bonus = 0): boolean {
  const price = storeBuyPrice(store, item, bonus);
  if(GameState.PartyManager.Gold < price) return false;
  GameState.PartyManager.AddGold(-price);
  // Endless stock hands out copies; the last of any other stock moves over itself.
  const bought = item.isInfinite() ? item.clone() : store.removeItem(item, 1);
  const held = GameState.InventoryManager.acquireItem(bought);
  if(held) notifyModuleItemAcquired(held, GameState.PartyManager.getCurrentPlayer());
  return true;
}

/** Moves one of `item` from the party to the store. */
export function sellToStore(store: Store, item: Item, bonus = 0): void {
  GameState.PartyManager.AddGold(storeSellPrice(store, item, bonus));
  const sold = GameState.InventoryManager.removeItem(item, 1);
  if(!sold) return;
  notifyModuleItemLost(sold, GameState.PartyManager.getCurrentPlayer());
  // Sold player items are finite store stock, not Infinite.
  sold.setInfinite(0);
  store.addItem(sold);
}
