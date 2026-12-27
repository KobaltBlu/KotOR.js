import type { GameObject } from "@engine/module/game-object/GameObject";
import { isCreature } from "@engine/module/guards/isCreature";
import { isDoor } from "@engine/module/guards/isDoor";
import { isPlaceable } from "@engine/module/guards/isPlaceable";

/**
 * Whether the object is in no state to follow an order: it is dead or
 * destroyed, or it is a party member who has been knocked out.
 *
 * @file ownerDown.ts
 */
export function isOwnerDown(owner: GameObject | undefined): boolean {
  if(isCreature(owner)){
    return !!owner.isDead?.() || (!!owner.isPartyMember?.() && owner.getHP?.() <= 0);
  }
  // A door bashed open becomes a plot object and works like any other after that.
  if(isDoor(owner) || isPlaceable(owner)) return !owner.plot && !!owner.isDead?.();
  return false;
}
