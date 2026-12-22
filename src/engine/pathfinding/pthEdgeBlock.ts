import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Door } from "@engine/module/door/Door";
import { isDoor } from "@engine/module/guards/isDoor";
import { isPlaceable } from "@engine/module/guards/isPlaceable";

/**
 * PathPointDFSGenerateSuccessors — when static walk blockers (detailed)
 * blocks an edge, drop it only for placeables, static doors and closed
 * locked doors. Other openable doors keep the PTH successor so scripted
 * opens can plot through; a locked one cannot be walked through, and a plan
 * across it only walks the mover into the door again and again.
 *
 * door.static is GFF "Static" at struct.
 */
export function isPthEdgeBlockedByObject(obj: GameObject | undefined | null): boolean {
  if(!obj) return false;
  if(isPlaceable(obj)){
    return true;
  }
  if(isDoor(obj)){
    const door = obj as Door;
    if(door.static) return true;
    return !!door.locked && !(door.isPassable?.() ?? door.isOpen?.());
  }
  return false;
}
