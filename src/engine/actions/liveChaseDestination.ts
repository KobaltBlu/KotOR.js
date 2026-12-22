import { Vector3 } from "@math";
import { Utility } from "@core/utility/Utility";
import { getPathPersonalSpace } from "@engine/combat/attackRange";
import { findOpenWalkLocation } from "@engine/pathfinding/openWalkLocation";
import type { Creature } from "@engine/module/creature/Creature";

const _dest = new Vector3();

/** Search radius when the caller gives no reach. */
const DEFAULT_SNAP_RADIUS = 20;

/**
 * Where a creature chasing a moving target should walk to: an open, visible
 * spot near the target. Both games walk a move-to-object toward the target
 * itself and stop once in use range, so a spot only counts when standing on
 * it puts the walker within `reach` of the target. A spot further out would
 * be reached while still out of range, and the walker would plan the same
 * spot again forever. With no such spot the target's own position is used;
 * the walk then ends as soon as the walker comes into range.
 */
export function snapLiveChaseDest(
  owner: Creature,
  live: Vector3,
  reach?: number
): Vector3 {
  _dest.copy(live);
  const area = owner.area;
  if(!area){
    return _dest.clone();
  }
  const limit = typeof reach === 'number' && reach > 0 ? reach : undefined;
  const ok = findOpenWalkLocation(area, live, _dest, {
    radius: limit ?? DEFAULT_SNAP_RADIUS,
    requireLineOfSight: true,
    personalSpace: getPathPersonalSpace(owner),
    owner,
    accept: limit === undefined
      ? undefined
      : (point: Vector3) => Utility.Distance2D(point, live) <= limit,
  });
  if(!ok){
    _dest.copy(live);
  }
  return _dest.clone();
}
