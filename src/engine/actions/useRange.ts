import { Vector3 } from "@math";
import { getCreaturePersonalSpace, getPathPersonalSpace } from "@engine/combat/attackRange";
import { getNearestActionPoint } from "@engine/combat/nearestActionPoint";
import { isSafeWalkPoint } from "@engine/pathfinding/safeWalkPoint";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { ActionType } from "@core/enums/actions/ActionType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { ModuleTriggerType } from "@core/enums/module/ModuleTriggerType";
import { GameState } from "@engine/runtime/GameState";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { Utility } from "@core/utility/Utility";

import { isCreature } from "@engine/module/guards/isCreature";
import { isDoor } from "@engine/module/guards/isDoor";
import { isPlaceable } from "@engine/module/guards/isPlaceable";
import { isTrigger } from "@engine/module/guards/isTrigger";

/**
 * use-range helpers (GetUseRange / GetIsInUseRange).
 *
 * Creature targets: cre_personal_space(self) + cre_personal_space(target) + 0.3; 1.4 in TSL
 * Door / placeable: personal_space + 0.75 (+5 for corpse placeables) at nearest action point.
 * A locked door, or a placeable marked for precise use, is used from the point itself when
 * there is room to stand on it.
 * A target being closed in on for an attack: the attack range (K1 creatures 0.3 more)
 * Trigger: personal_space + 0.5 at its nearest point; an exit: personal_space at its position
 * GetIsInUseRange adds +0.1 slack, visual LOS / hasVisualLos to the use point (not object origin),
 * then compares 2D distance² to that point.
 */

export type UseRangeResult = {
  ok: boolean;
  point: Vector3;
  range: number;
};

/** Precise use: how near the use point itself one has to stand. */
const PRECISE_USE_RANGE = 0.1;
/** TSL: every creature is used, and duelled, from here whatever its size. */
const TSL_CREATURE_USE_RANGE = 1.4;
/** TSL: where a lightsaber is held to a door it cuts. */
const TSL_DOOR_CUTTING_RANGE = 1.0;

function isCuttingDoor(owner: Creature): boolean {
  return GameState.GameKey === GameEngineType.TSL &&
    !!owner.actionQueue?.some?.((action) => action?.type === ActionType.ActionDoorSaber);
}

export function getUseRange(
  owner: Creature,
  target: GameObject,
  attackDoorMode: boolean = false
): UseRangeResult {
  let range = getPathPersonalSpace(owner);

  const approach = owner.attackApproach?.target === target ? owner.attackApproach : undefined;

  if(isCreature(target)){
    if(GameState.GameKey === GameEngineType.TSL){
      range = TSL_CREATURE_USE_RANGE;
    }else if(approach){
      range = approach.range + 0.3;
    }else{
      range = getCreaturePersonalSpace(owner) + getCreaturePersonalSpace(target) + 0.3;
    }
    return {
      ok: true,
      point: new Vector3(target.position.x, target.position.y, target.position.z),
      range,
    };
  }

  if(isTrigger(target)){
    // An exit is walked up to at its own position; a mine is worked on from its edge.
    if(target.type == ModuleTriggerType.TRANSITION){
      return { ok: true, point: new Vector3(target.position.x, target.position.y, target.position.z), range };
    }
    range = range + 0.5;
    const point = typeof target.getNearestPoint === 'function'
      ? target.getNearestPoint(owner.position)
      : new Vector3(target.position.x, target.position.y, target.position.z);
    return { ok: true, point, range };
  }

  if(isDoor(target)){
    const point = getNearestActionPoint(target, owner.position, owner);
    if(approach){
      range = approach.range;
    }else if(isCuttingDoor(owner)){
      range = TSL_DOOR_CUTTING_RANGE;
    }else if(
      !attackDoorMode &&
      target.isLocked?.() &&
      target.getDoorAppearance?.()?.preciseuse &&
      isSafeWalkPoint(owner.area, point, owner)
    ){
      range = PRECISE_USE_RANGE;
    }else{
      range = range + 0.75;
    }
    return { ok: true, point, range };
  }

  if(isPlaceable(target)){
    const point = getNearestActionPoint(target, owner.position, owner);
    const precise = !attackDoorMode &&
      !!target.placeableAppearance?.preciseuse &&
      isSafeWalkPoint(owner.area, point, owner);
    range = precise ? PRECISE_USE_RANGE : range + 0.75;
    if(target.isCorpse){
      range = range + 5.0;
    }
    return { ok: true, point, range };
  }

  // Item / default: personal space only at object position
  return {
    ok: true,
    point: new Vector3(target.position.x, target.position.y, target.position.z),
    range,
  };
}

/**
 * GetIsInUseRange:
 * GetUseRange → visual LOS / hasVisualLos(eye→usePoint) → dist² ≤ (useRange + extra + 0.1)².
 * Doors/placeables use the nearest action point, not object origin.
 */
export function isInUseRange(
  owner: Creature,
  target: GameObject,
  extraRange: number = 0.0
): boolean {
  if(!owner || !target){
    return false;
  }
  if(owner.area && target.area && owner.area !== target.area){
    return false;
  }

  const use = getUseRange(owner, target, false);
  if(!use.ok){
    return false;
  }

  const allow = use.range + extraRange + 0.1;
  const dist = Utility.Distance2D(owner.position, use.point);
  if(dist * dist > allow * allow){
    return false;
  }

  // Already on / at the use point — no meaningful LOS segment (still calls
  // visual LOS / hasVisualLos, but a zero-length ray has no direction).
  if(dist < 0.05){
    return true;
  }

  // visual LOS / hasVisualLos to use point, excluding source + target ids.
  // Skip room walkmesh face tests — those false-block door/placeable use.
  // The sight line itself has no length limit: the range is judged flat
  // above, so a point well below the floor (dan13_wp_bastila1 sits 5m under
  // the Enclave walkway) must not fail on a 3D length cap.
  const dz = owner.position.z - use.point.z;
  const reach = Math.sqrt(dist * dist + dz * dz) + 2.0;
  return owner.hasLineOfSight(target, Math.max(allow + 2.0, reach), {
    ignorePerceptionRange: true,
    eyeHeight: 1.5,
    ignoreObject: target,
    toPosition: use.point,
    skipRoomWalkmesh: true,
  });
}

/**
 * Front-queue MoveToPoint into use range. Returns true if a move was queued.
 */
export function queueMoveIntoUseRange(
  owner: Creature,
  target: GameObject,
  groupId: number = -1,
  options: {
    extraRange?: number;
    run?: boolean;
    timeout?: number;
  } = {}
): boolean {
  if(isInUseRange(owner, target, options.extraRange ?? 0)){
    return false;
  }

  const use = getUseRange(owner, target, false);
  // use.point is already PositionWalkable-gated; do not re-snap with owner
  // perspace — that shoved doorway destinations deep into the room.
  const dest = use.point;

  const move = new GameState.ActionFactory.ActionMoveToPoint(undefined, groupId);
  move.setParameter(0, ActionParameterType.FLOAT, dest.x);
  move.setParameter(1, ActionParameterType.FLOAT, dest.y);
  move.setParameter(2, ActionParameterType.FLOAT, dest.z);
  move.setParameter(3, ActionParameterType.DWORD, target.area?.id ?? owner.area?.id ?? 0);
  move.setParameter(4, ActionParameterType.DWORD, target.id);
  move.setParameter(5, ActionParameterType.INT, options.run === false ? 0 : 1);
  // Move arrive = useRange + extra (GetIsInUseRange adds another +0.1 slack)
  move.setParameter(6, ActionParameterType.FLOAT, use.range + (options.extraRange ?? 0));
  move.setParameter(7, ActionParameterType.INT, 0);
  // Untimed, as the game queues it: a move that cannot plan fails instead
  // of being placed on its goal (timed moves jump when no path exists).
  move.setParameter(8, ActionParameterType.FLOAT, options.timeout ?? 0);
  owner.actionQueue.addFront(move);
  return true;
}
