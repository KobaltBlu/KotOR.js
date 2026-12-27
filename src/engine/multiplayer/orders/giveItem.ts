import type { Item } from "@engine/module/Item";
import { withBag } from "@engine/multiplayer/bags/guestBags";
import type { Bag } from "@engine/multiplayer/bags/guestBags";
import { OrderRefused } from "@engine/multiplayer/orders/OrderRefused";
import { isPrivateItem } from "@engine/multiplayer/private-talks/privateThings";
import { GameState } from "@engine/runtime/GameState";

/** Moves one of an item from the bag in use to another player's; the host's when undefined. */
export function giveItem(item: Item | undefined, to: Bag | undefined): void {
  const bag = GameState.InventoryManager.inventory;
  if(!item || !bag.includes(item)) throw new OrderRefused('You no longer have that item');
  if(item.plot && isPrivateItem(item.getTag())) throw new OrderRefused('That item is yours alone');
  if(item.plot) throw new OrderRefused('Everyone already shares that item');
  let given = item;
  // The last one goes as it is, with everything fitted to it.
  if(item.getStackSize() > 1){
    given = item.clone();
    given.setStackSize(1);
    item.setStackSize(item.getStackSize() - 1);
  }else{
    bag.splice(bag.indexOf(item), 1);
  }
  withBag(to, () => GameState.InventoryManager.acquireItem(given));
}

/** Moves credits from the player whose bag is in use to another; the host when undefined. */
export function giveCredits(amount: number, to: Bag | undefined): void {
  const { PartyManager } = GameState;
  if(amount <= 0) throw new OrderRefused('That is nothing to give');
  if(PartyManager.Gold < amount) throw new OrderRefused('You don\'t have that many credits');
  PartyManager.AddGold(-amount);
  withBag(to, () => PartyManager.AddGold(amount));
}
