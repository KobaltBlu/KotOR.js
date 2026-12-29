import { Vector3, type Box3 } from "@math";
import type { Area } from "@engine/module/area/Area";
import { GameState } from "@engine/runtime/GameState";
import { findOpenWalkLocation } from "@engine/pathfinding/openWalkLocation";
import { isSafeWalkPoint } from "@engine/pathfinding/safeWalkPoint";

/** How far round the object creatures are looked at. */
const BUDGE_MARGIN = 3;
/** How far off a free spot may be. */
const BUDGE_SEARCH_RADIUS = 10;

/** Move creatures out of something that has just appeared: a metre away from its middle, then to the nearest free spot. */
export function budgeCreatures(area: Area, center: Vector3, box: Box3): void {
  const spot = new Vector3();
  for(const creature of [...area.creatures, ...GameState.PartyManager.party]){
    if(!creature || creature.isDead()) continue;
    const at = creature.position;
    if(at.x <= box.min.x - BUDGE_MARGIN || at.x >= box.max.x + BUDGE_MARGIN) continue;
    if(at.y <= box.min.y - BUDGE_MARGIN || at.y >= box.max.y + BUDGE_MARGIN) continue;
    if(isSafeWalkPoint(area, at, creature)) continue;
    const away = spot.copy(at).sub(center).normalize().add(at).clone();
    if(findOpenWalkLocation(area, away, spot, { radius: BUDGE_SEARCH_RADIUS, owner: creature })){
      creature.position.copy(spot);
    }
  }
}
