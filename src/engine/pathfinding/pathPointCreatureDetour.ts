import type { Vector3 } from "@math";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { getCreaturePersonalSpace, getPathPersonalSpace } from "@engine/combat/attackRange";

/**
 * Length of the walk from→to when it has to swing out past a creature
 * standing on it: by way of a point to the left of the creature, both their
 * personal spaces away. Only the length counts for the route; the walker finds
 * its own way round when it gets there.
 *
 * @file pathPointCreatureDetour.ts
 */
export function creatureDetourLength(
  from: Vector3,
  to: Vector3,
  blocker: GameObject,
  owner?: GameObject
): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  if(len < 1e-6) return len;

  const reach = getPathPersonalSpace(owner as Creature) + (
    getPathPersonalSpace(blocker as Creature) || getCreaturePersonalSpace(blocker as Creature)
  );
  const x = blocker.position.x - dy / len * reach;
  const y = blocker.position.y + dx / len * reach;
  return Math.hypot(x - from.x, y - from.y) + Math.hypot(to.x - x, to.y - y);
}
