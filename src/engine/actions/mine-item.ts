/**
 * The mine item a creature plants comes out of that creature's inventory;
 * for a party member that is the shared party inventory. Both games take
 * one from the stack, and the last one goes away entirely.
 *
 * @file mine-item.ts
 */

export interface MineItemLike {
  getStackSize(): number;
  setStackSize(size: number): void;
}

export interface MineInventory<T extends MineItemLike> {
  /** Items the planter holds. */
  items: readonly T[];
  /** Take the item out of the inventory altogether. */
  remove(item: T): void;
}

/** Whether the planter still holds the mine item. */
export function holdsMineItem<T extends MineItemLike>(inventory: MineInventory<T>, item: T | undefined): boolean {
  return !!item && inventory.items.includes(item);
}

/**
 * Use one mine from the planter's inventory. Returns false when the planter
 * no longer holds it.
 */
export function takePlantedMine<T extends MineItemLike>(inventory: MineInventory<T>, item: T): boolean {
  if(!holdsMineItem(inventory, item)) return false;
  const stack = item.getStackSize() | 0;
  if(stack < 2){
    inventory.remove(item);
  }else{
    item.setStackSize(stack - 1);
  }
  return true;
}
