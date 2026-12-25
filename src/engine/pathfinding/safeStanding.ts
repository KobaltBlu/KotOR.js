import { Vector3 } from "@math";
import type { Creature } from "@engine/module/creature/Creature";
import { getPathPersonalSpace } from "@engine/combat/attackRange";
import { isSafeWalkPoint } from "@engine/pathfinding/safeWalkPoint";
import { findOpenWalkLocation } from "@engine/pathfinding/openWalkLocation";
import { teleportObject } from "@engine/movement/teleport";

/**
 * Recover a creature that is on a walk face but inside the personal-space
 * wall buffer (walkable feet, unsafe capsule). Used when AI MoveTo ends on
 * a PreferWalkable lip that WASD cannot leave.
 *
 * @param prefer Spots to try first; any safe one does if none of these is.
 * @returns true if the creature was teleported to a safe stand.
 */

const _safeStand = new Vector3();

export function ensureSafeStandingPosition(
  creature: Creature,
  prefer?: (point: Vector3) => boolean
): boolean {
  const area = creature?.area;
  if(!area || !creature.position){
    return false;
  }
  if(isSafeWalkPoint(area, creature.position, creature)){
    return false;
  }

  const perspace = getPathPersonalSpace(creature) || 0.5;
  const radius = Math.max(2, perspace * 2);
  const find = (accept?: (point: Vector3) => boolean) =>
    findOpenWalkLocation(area, creature.position, _safeStand, {
      radius,
      personalSpace: perspace,
      owner: creature,
      accept,
    });
  if(!(prefer && find(prefer)) && !find()){
    return false;
  }

  teleportObject(creature, _safeStand, 0, 0, {
    caller: "ensureSafeStandingPosition",
  });
  return true;
}
