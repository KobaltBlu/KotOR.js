import { GameState } from "@engine/runtime/GameState";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Item } from "@engine/module/Item";
import { bagHolding, carriedElsewhere } from "@engine/multiplayer/bags/guestBags";
import { notifyModuleItemLost } from "@engine/actions/itemTransfer";

/** "This object cannot be opened through conventional means." */
export const FEEDBACK_KEY_REQUIRED = 0xf;
/** "You used a key." */
export const FEEDBACK_KEY_USED = 0x10;

function isPartyMember(obj: any): boolean {
  return !!obj && (GameState.PartyManager?.party?.indexOf(obj) ?? -1) >= 0;
}

/**
 * The key a would-be opener carries for a lock, or undefined. Both games
 * accept any lock with a key tag set (Key Required only stops other ways of
 * opening it): the key can be in the opener's inventory (the shared party
 * inventory for party members) or in one of its equip slots.
 */
export function findKeyForLock(opener: GameObject | undefined, keyName: string): Item | undefined {
  const tag = (keyName || '').trim().toLowerCase();
  if(!tag || !opener) return undefined;
  const matches = (item: any) => !!item && String(item.getTag?.() ?? item.tag ?? '').toLowerCase() === tag;

  const inventory: Item[] = isPartyMember(opener)
    ? [...(GameState.InventoryManager?.inventory ?? []), ...carriedElsewhere()]
    : ((opener as any).inventory ?? []);
  const carried = inventory.find(matches);
  if(carried) return carried;

  const getItemInSlot = (opener as any).getItemInSlot;
  if(typeof getItemInSlot === 'function'){
    for(let i = 0; i < 20; i++){
      const item = getItemInSlot.call(opener, 1 << i);
      if(matches(item)) return item;
    }
  }
  return undefined;
}

/** Take a used-up key away from whoever carried it. */
export function removeUsedKey(opener: GameObject, key: Item): void {
  if(isPartyMember(opener) && GameState.InventoryManager && bagHolding(key)){
    GameState.InventoryManager.removeItem(key);
  }else{
    opener.removeItem?.(key);
  }
  if((key.getStackSize?.() ?? 1) < 2) notifyModuleItemLost(key, opener);
}
