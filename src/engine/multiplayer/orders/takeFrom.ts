import type { GameObject } from "@engine/module/game-object/GameObject";
import { isPlaceable } from "@engine/module/guards/isPlaceable";
import type { Item } from "@engine/module/Item";
import { GameState } from "@engine/runtime/GameState";

/** Changes whenever something is put in, taken out or counted differently. */
export function contentsKey(items: readonly Item[]): string {
  return items.map((item) => `${item.id}x${item.getStackSize()}`).join();
}

/** Moves these things from a container to the bag in use. `contents` is what this player finds in it, which may be only theirs. */
export function takeFrom(container: GameObject, contents: Item[], wanted: readonly Item[], taker: GameObject): void {
  const taken = wanted.filter((item) => contents.includes(item));
  for(const item of taken) contents.splice(contents.indexOf(item), 1);
  GameState.InventoryManager.acquireItems([...taken], container);
  // Scripts watch over what everyone shares.
  if(contents === container.inventory && isPlaceable(container)) container.itemsTaken(taken, taker);
}
