import type { Area } from "@engine/module/area/Area";
import type { Item } from "@engine/module/Item";
import { GameState } from "@engine/runtime/GameState";

/** Items lie this far above the spot they were put on. */
const GROUND_CLEARANCE = 0.1;

/** Put an item in the area where scripts can find it, then show it there. */
export function layItemOnGround(item: Item, area: Area): Promise<void> {
  item.placedInWorld = true;
  area.attachObject(item);
  return showGroundItem(item);
}

/**
 * Draw an item where it lies. The container carries its place and facing; the
 * model inside it is laid on its side when the base item says so.
 */
export async function showGroundItem(item: Item, group: any = GameState.group.placeables): Promise<void> {
  const model = await item.loadModel();
  if(!model || item.destroyed || !item.placedInWorld) return;
  model.userData.gameObject = item;
  model.name = item.getTag();
  model.position.set(0, 0, GROUND_CLEARANCE);
  model.rotation.set(0, item.baseItem?.rotateOnGround ? Math.PI / 2 : 0, 0);
  item.rotation.z = -Math.atan2(item.xOrientation || 0, item.yOrientation || 0);
  item.container.add(model);
  if(item.container.parent !== group){
    group.add(item.container);
  }
  item.getCurrentRoom();
}
