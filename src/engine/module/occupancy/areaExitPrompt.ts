import { Vector3 } from "@math";
import { ModuleDoorOpenState } from "@core/enums/module/ModuleDoorOpenState";
import { ModuleTriggerType } from "@core/enums/module/ModuleTriggerType";
import type { Area } from "@engine/module/area/Area";
import type { Door } from "@engine/module/door/Door";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Trigger } from "@engine/module/Trigger";
import { segmentCrossingXY, type XYPoint } from "@engine/module/occupancy/geometry";
import { isStaticWalkClearDetailed } from "@engine/pathfinding/staticWalkBlockers";
import { hasVisualLos } from "@engine/pathfinding/visualLos";

/**
 * Which way out of the area the player is looking at. Both games name the
 * destination of the exit up to 8 m ahead in the direction of the camera,
 * as long as nothing stands between it and the player.
 *
 * @file areaExitPrompt.ts
 */

/** How far ahead an exit is named. */
const EXIT_PROMPT_RANGE = 8;
/** Without a model to measure, a door counts within 30 degrees of straight ahead. */
const MODELLESS_DOOR_DOT = 0.866;
/** Height sight is checked at for a character whose model has no head. */
const HEADLESS_EYE_HEIGHT = 1;

const _forward = new Vector3();
const _reach = new Vector3();
const _hit = new Vector3();
const _eye = new Vector3();
const _seen = new Vector3();
const _floorHit = new Vector3();
const _doorMin = new Vector3();
const _doorMax = new Vector3();

function distanceSqXY(a: XYPoint, b: XYPoint): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

/** Where the look line first meets the trigger's outline, going round it in order. */
function meetTrigger(trigger: Trigger, from: XYPoint, to: XYPoint, out: Vector3): boolean {
  const vertices = trigger.worldVertices;
  for(let i = 0; i < vertices.length; i++){
    if(segmentCrossingXY(from, to, vertices[i], vertices[(i + 1) % vertices.length], out)) return true;
  }
  return false;
}

/** Where the look line meets the doorway, as wide as the door's model. */
function meetDoor(door: Door, from: Vector3, to: Vector3, facing: Vector3, out: Vector3): boolean {
  const dx = door.position.x - from.x;
  const dy = door.position.y - from.y;
  const ahead = dx * facing.x + dy * facing.y;
  if(ahead < 0) return false;

  const header = door.model?.modelHeader;
  if(header && header.boundingMaxX > header.boundingMinX){
    door.container.updateMatrix();
    _doorMin.set(header.boundingMinX, 0, 0).applyMatrix4(door.container.matrix);
    _doorMax.set(header.boundingMaxX, 0, 0).applyMatrix4(door.container.matrix);
    return segmentCrossingXY(from, to, _doorMin, _doorMax, out);
  }

  const distance = Math.hypot(dx, dy);
  if(distance >= EXIT_PROMPT_RANGE || ahead < MODELLESS_DOOR_DOT * distance) return false;
  out.copy(door.position);
  return true;
}

function isOpenExitDoor(door: Door): boolean {
  return !door.destroyed && !!door.getLinkedToModule() && (
    door.openState === ModuleDoorOpenState.OPEN1 || door.openState === ModuleDoorOpenState.OPEN2
  );
}

/** Nothing solid at eye height, and floor all the way. */
function isInSight(area: Area, player: GameObject, eyeZ: number, hit: XYPoint, exit: GameObject): boolean {
  _eye.set(player.position.x, player.position.y, eyeZ);
  _seen.set(hit.x, hit.y, eyeZ);
  if(!hasVisualLos(area, _eye, _seen, { eyeHeight: 0, ignoreSource: player, ignoreObject: exit, bothSides: true })) return false;
  _floorHit.set(hit.x, hit.y, player.position.z);
  return isStaticWalkClearDetailed(area, player.position, _floorHit, { personalSpace: 0.001, meshOnly: true }).clear;
}

function eyeHeightOf(player: GameObject): number {
  const head = (player.model as any)?.headhook;
  return head ? head.getWorldPosition(_eye).z : player.position.z + HEADLESS_EYE_HEIGHT;
}

/**
 * The exit whose destination should be named now.
 * @param cameraForward - direction the camera looks in; its tilt is ignored
 * @param isTSL - TSL names the farther of two open doors, K1 the nearer
 */
export function findAreaExitAhead(
  area: Area,
  player: GameObject,
  cameraForward: Vector3,
  isTSL: boolean,
): Door | Trigger | undefined {
  _forward.set(cameraForward.x, cameraForward.y, 0);
  if(_forward.lengthSq() < 1e-8) return undefined;
  _forward.normalize();
  const from = player.position;
  _reach.copy(from).addScaledVector(_forward, EXIT_PROMPT_RANGE);
  const eyeZ = eyeHeightOf(player);

  let found: Door | Trigger | undefined;
  let foundDistanceSq = Infinity;

  for(const door of area.doors){
    if(!isOpenExitDoor(door) || !meetDoor(door, from, _reach, _forward, _hit)) continue;
    const distanceSq = distanceSqXY(_hit, from);
    if(found && (isTSL ? foundDistanceSq >= distanceSq : distanceSq >= foundDistanceSq)) continue;
    if(!isInSight(area, player, eyeZ, _hit, door)) continue;
    found = door;
    foundDistanceSq = door.position.distanceToSquared(from);
  }

  for(const trigger of area.triggers){
    if(trigger.type !== ModuleTriggerType.TRANSITION || trigger.destroyed) continue;
    if(!meetTrigger(trigger, from, _reach, _hit)) continue;
    const distanceSq = distanceSqXY(_hit, from);
    if(found && distanceSq >= foundDistanceSq) continue;
    if(!isInSight(area, player, eyeZ, _hit, trigger)) continue;
    found = trigger;
    // The remembered point is at eye height, so it counts as a little farther.
    foundDistanceSq = distanceSq + (eyeZ - from.z) ** 2;
  }

  return found;
}
