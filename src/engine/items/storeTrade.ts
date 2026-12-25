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
  // Infinite stock is copied; InventoryManager.addItem clears the copy's Infinite flag.
  GameState.InventoryManager.addItem(item.template, true);
  if(!item.isInfinite?.()){
    item.setStackSize(item.getStackSize() - 1);
    if(item.getStackSize() <= 0){
      const stock = store.getInventory();
      const index = stock.indexOf(item);
      if(index >= 0) stock.splice(index, 1);
    }
  }
  return true;
}

/** Moves one of `item` from the party to the store. */
export function sellToStore(store: Store, item: Item, bonus = 0): void {
  GameState.PartyManager.AddGold(storeSellPrice(store, item, bonus));
  GameState.InventoryManager.removeItem(item, 1);
  try{
    const sold = new GameState.Module.Area.Item(item.template);
    sold.initProperties?.();
    sold.setStackSize?.(1);
    // Sold player items are finite store stock, not Infinite.
    sold.setInfinite?.(0);
    const stacked = store.addItem(sold);
    stacked.setPossessor?.(store);
  }catch(_e){ /* optional stock return */ }
}
