import { Vector3 } from "@math";
import type { Creature } from "@engine/module/creature/Creature";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { ActionType } from "@core/enums/actions/ActionType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameObjectConstant } from "@core/enums/module/GameObjectConstant";
import { getCreaturePersonalSpace, getPathPersonalSpace } from "@engine/combat/attackRange";
import { probeDriveStepClear } from "@engine/pathfinding/driveStepClear";
import { findOpenWalkLocation } from "@engine/pathfinding/openWalkLocation";
import { GameState } from "@engine/runtime/GameState";
import { isCreatureNudgeable } from "@engine/pathfinding/nudgeableCreature";
import { teleportObject } from "@engine/movement/teleport";
import { setMovementAuthority } from "@engine/movement/creatureMovementState";
import { MovementAuthority } from "@engine/movement/types";

/**
 * If `other` may be pushed, get it off the mover's line of travel: to a safe
 * spot beside the line that no wall or door cuts off, or else past the mover.
 * In K1 it is put there, in TSL it runs there.
 *
 * @file friendlyNudge.ts
 */

const _proj = new Vector3();
const _push = new Vector3();
const _dest = new Vector3();
const _open = new Vector3();
const _behind = new Vector3();
const _stand = new Vector3();
/** How far a safe spot may be from the spot beside the line, and from the one behind the mover. */
const PUSH_RADIUS = 5;
const BEHIND_RADIUS = 4;

/**
 * Project point P onto the line through A and B (2D), write into out.
 */
function lineProject2D(
  a: Vector3,
  b: Vector3,
  p: Vector3,
  out: Vector3
): void {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const apx = p.x - a.x;
  const apy = p.y - a.y;
  const abLenSq = abx * abx + aby * aby;
  let t = 0;
  if(abLenSq > 1e-12){
    t = (apx * abx + apy * aby) / abLenSq;
  }
  out.set(a.x + abx * t, a.y + aby * t, p.z);
}

/**
 * @param self Mover
 * @param other Friendly to push
 * @param to Intended destination (along travel)
 * @param from Mover start (usually self.position before step)
 * @returns true if other was pushed or is on its way aside
 */
export function nudgeFriendlyCreatures(
  self: Creature,
  other: Creature,
  to: Vector3,
  from?: Vector3
): boolean {
  if(!self || !other) return false;
  if(!isCreatureNudgeable(self, other)) return false;

  const start = from ?? self.position;
  const radius =
    getCreaturePersonalSpace(other) + 0.1 + getCreaturePersonalSpace(self);

  lineProject2D(start, to, other.position, _proj);

  _push.set(
    other.position.x - _proj.x,
    other.position.y - _proj.y,
    0
  );
  const len = Math.hypot(_push.x, _push.y);
  if(len < 1e-6){
    // Collinear — push perpendicular to travel
    const dx = to.x - start.x;
    const dy = to.y - start.y;
    const plen = Math.hypot(dx, dy);
    if(plen < 1e-6) return false;
    _push.set(-dy / plen, dx / plen, 0);
  }else{
    _push.x /= len;
    _push.y /= len;
  }

  _dest.set(
    _proj.x + _push.x * radius,
    _proj.y + _push.y * radius,
    other.position.z
  );

  const area = self.area ?? other.area;
  if(!area) return false;
  const facing = self.rotation?.z ?? 0;
  _behind.set(start.x + Math.sin(facing), start.y - Math.cos(facing), start.z);
  // The spot must stay clear once the mover is alongside, so it is looked for
  // as if the mover already were.
  _stand.copy(self.position);
  self.position.set(_proj.x, _proj.y, _stand.z);
  const aside =
    findOpenWalkLocation(area, _dest, _open, { radius: PUSH_RADIUS, owner: other }) &&
    probeDriveStepClear(area, other.position, _open, {
      owner: other,
      personalSpace: getPathPersonalSpace(other),
      softClearStartOverlap: true,
      collectHitInfo: false,
    }).clear;
  // Nowhere to go ahead: past the mover instead.
  const behind = !aside && findOpenWalkLocation(area, _behind, _open, { radius: BEHIND_RADIUS, owner: other });
  self.position.copy(_stand);

  if(aside){
    if(GameState.GameKey === GameEngineType.TSL) stepAside(other, _open);
    else placeAt(other, _open);
    return true;
  }
  if(!behind) return false;
  placeAt(other, _open);
  GameState.PartyManager?.FindFollowPath?.(other);
  return true;
}

function placeAt(other: Creature, spot: Vector3): void {
  setMovementAuthority(other, MovementAuthority.FriendNudge);
  teleportObject(other, spot, 0, 0, {
    findGround: true,
    caller: "nudgeFriendlyCreatures",
  });
}

/** TSL: the pushed creature runs aside itself, unless it is on its way somewhere. */
function stepAside(other: Creature, spot: Vector3): void {
  const queue = other.actionQueue;
  for(let i = 0; i < (queue?.length ?? 0); i++){
    const type = queue[i]?.type;
    if(type === ActionType.ActionMoveToPoint || type === ActionType.ActionCheckMoveToObjectRadius) return;
  }
  other.clearAllActions();
  const move = new GameState.ActionFactory.ActionMoveToPoint();
  move.setParameter(0, ActionParameterType.FLOAT, spot.x);
  move.setParameter(1, ActionParameterType.FLOAT, spot.y);
  move.setParameter(2, ActionParameterType.FLOAT, spot.z);
  move.setParameter(3, ActionParameterType.DWORD, other.area?.id ?? GameObjectConstant.OBJECT_INVALID);
  move.setParameter(4, ActionParameterType.DWORD, GameObjectConstant.OBJECT_INVALID);
  move.setParameter(5, ActionParameterType.INT, 1);
  move.setParameter(6, ActionParameterType.FLOAT, 0);
  move.setParameter(7, ActionParameterType.INT, 0);
  move.setParameter(8, ActionParameterType.FLOAT, 0);
  other.actionQueue.addFront(move);
}
