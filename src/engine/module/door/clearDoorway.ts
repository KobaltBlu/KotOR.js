import { Vector3 } from "@math";
import { getNearestActionPoint } from "@engine/combat/nearestActionPoint";
import type { Creature } from "@engine/module/creature/Creature";
import type { Door } from "@engine/module/door/Door";
import { findOpenWalkLocation } from "@engine/pathfinding/openWalkLocation";
import { isSafeWalkPoint } from "@engine/pathfinding/safeWalkPoint";

/** How far around the door creatures are looked at (m). */
const REACH = 3;
/** How far away a free spot may be (m). */
const SEARCH_RADIUS = 10;

/**
 * A door has just opened or closed. Whoever can no longer stand where they are
 * is put on the nearest free spot: beside a closed door, away from an open one.
 *
 * @file clearDoorway.ts
 */
export function clearDoorway(door: Door): void {
  const { area, box } = door;
  if(!area || !box || box.isEmpty()) return;
  const spot = new Vector3();
  for(const creature of new Set<Creature>(area.creatures ?? [])){
    const { x, y } = creature.position;
    if(x <= box.min.x - REACH || x >= box.max.x + REACH || y <= box.min.y - REACH || y >= box.max.y + REACH) continue;
    if(creature.isDead() || isSafeWalkPoint(area, creature.position, creature)) continue;
    if(door.isOpen()){
      spot.copy(creature.position).sub(door.position).normalize().add(creature.position);
    }else{
      spot.copy(getNearestActionPoint(door, creature.position, creature));
    }
    if(findOpenWalkLocation(area, spot.clone(), spot, { radius: SEARCH_RADIUS, owner: creature })){
      creature.setPosition(spot);
    }
  }
}
