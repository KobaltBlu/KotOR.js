import type { Creature } from "@engine/module/creature/Creature";
import { findOpenWalkLocation } from "@engine/pathfinding/openWalkLocation";
import { Vector3 } from "@math";

/** Metres past the foe, on the far side from the other hero. */
const FAR_SIDE = 2;
/** Metres round that spot in which to look for room. */
const ROOM = 1.5;
/** How nearly opposite each other two are, as the cosine between them seen from the foe. */
const OPPOSITE = -0.5;

/** Whether the foe is between the two. */
export function isAcross(one: Creature, foe: Creature, other: Creature): boolean {
  const [a, b] = [one, other].map(({ position }) => new Vector3().subVectors(position, foe.position).setZ(0).normalize());
  return a.dot(b) < OPPOSITE;
}

/** The spot across the foe from someone, or undefined when nobody can stand there. */
export function farSide(from: Creature, foe: Creature, who: Creature): Vector3 | undefined {
  const away = new Vector3().subVectors(foe.position, from.position).setZ(0);
  if (!away.length()) return undefined;
  const spot = away.normalize().multiplyScalar(FAR_SIDE).add(foe.position);
  const open = new Vector3();
  return findOpenWalkLocation(foe.area, spot, open, { radius: ROOM, owner: who }) ? open : undefined;
}
