import type { Creature } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";

/**
 * Take an item off without it passing through the inventory, where it could
 * join a stack of its kind. For an item that goes straight to another slot.
 */
export function takeFromSlot(wearer: Creature, slot: number): Item | undefined {
  const item = wearer.GetItemInSlot(slot) || undefined;
  if(item) item.removingFromPossessor = true;
  try{
    wearer.unequipSlot(slot);
  }finally{
    if(item) item.removingFromPossessor = false;
  }
  return item;
}
