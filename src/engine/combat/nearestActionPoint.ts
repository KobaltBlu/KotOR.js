import { composeObjectWalkmeshLocalToWorld } from "@engine/pathfinding/doorWalkmeshMatrix";
import { Vector3 } from "@math";
import { getPathPersonalSpace } from "@engine/combat/attackRange";
import type { Door } from "@engine/module/door/Door";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Placeable } from "@engine/module/Placeable";
import type { OdysseyWalkMesh } from "@engine/odyssey/OdysseyWalkMesh";

import { isDoor } from "@engine/module/guards/isDoor";
import { isPlaceable } from "@engine/module/guards/isPlaceable";

/**
 * GetNearestActionPoint
 * GetNearestActionPoint.
 *
 * Prefer nearer walkable candidate (mesh use positions / transition line).
 * uses PositionWalkable — it does NOT shove the point by personal space.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file nearestActionPoint.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

const _tmpA = new Vector3();
const _tmpB = new Vector3();
const _closest = new Vector3();

type AreaWalk = {
  isPointWalkable?: (p: Vector3) => boolean;
  getNearestWalkablePoint?: (p: Vector3, r?: number) => Vector3;
};

/**
 * PositionWalkable gate: keep the point if walkable; otherwise a tiny
 * snap only. Passing owner perspace into getNearestWalkablePoint pushed
 * doorway points deep into the room ("walk away then use").
 */
function preferWalkable(
  area: AreaWalk | undefined,
  point: Vector3
): Vector3 {
  if(area?.isPointWalkable?.(point)){
    return point.clone();
  }
  if(area?.getNearestWalkablePoint){
    return area.getNearestWalkablePoint(point, 0.05);
  }
  return point.clone();
}

function getWalkmesh(obj: GameObject): OdysseyWalkMesh | undefined {
  return (obj as any)?.collisionManager?.walkmesh as OdysseyWalkMesh | undefined;
}

function pushMeshUsePositions(obj: GameObject, out: Vector3[]): void {
  const walkmesh = getWalkmesh(obj);
  if(!walkmesh?.getRelativeUsePositionWorld) return;

  // Bring LocalToWorld up to date from the object's pose so spawned
  // placeables/bodybags get absolute use points. Doors and placeables compose
  // pose * BWM header offset; anything else uses its pose alone.
  const owner = obj as GameObject & { syncWalkmeshMatrix?: () => void };
  if(typeof owner.syncWalkmeshMatrix === 'function'){
    owner.syncWalkmeshMatrix();
  }else if(obj?.position && obj?.rotation){
    composeObjectWalkmeshLocalToWorld(walkmesh.matrixWorld, obj.position, obj.rotation, walkmesh.header?.position);
    walkmesh.mat4.copy(walkmesh.matrixWorld);
  }

  const p1 = walkmesh.getRelativeUsePositionWorld(1, _tmpA);
  const p2 = walkmesh.getRelativeUsePositionWorld(2, _tmpB);
  if(p1) out.push(p1.clone());
  if(p2) out.push(p2.clone());
}

/**
 * Among candidates, pick the nearest to `from` that is walkable (or soft-snapped).
 * matches engine behavior: nearer first, require PositionWalkable.
 */
function pickNearestWalkable(
  area: AreaWalk | undefined,
  from: Vector3,
  candidates: Vector3[]
): Vector3 | undefined {
  let best: Vector3 | undefined;
  let bestDist = Infinity;

  for(let i = 0; i < candidates.length; i++){
    const raw = candidates[i];
    const walked = preferWalkable(area, raw);
    // Reject snaps that drift far from the candidate (bad walkmesh shove).
    // Measured across the floor: a use point on a wall-mounted console sits
    // about a metre above the floor it snaps down to, and that drop is not a
    // shove.
    const driftX = walked.x - raw.x;
    const driftY = walked.y - raw.y;
    if(driftX * driftX + driftY * driftY > 1.0){
      if(!area?.isPointWalkable?.(raw)){
        continue;
      }
    }
    const d = from.distanceToSquared(walked);
    if(d < bestDist){
      bestDist = d;
      best = walked;
    }
  }
  return best;
}

/**
 * Door: the walkmesh's two use positions, nearer walkable wins. The
 * transition line is only a fallback for a door with no use positions: it is
 * a fixed 10 m span, so on a narrow door its ends lie well past the frame and
 * would send the mover to stand beside the wall instead of at the door.
 */
export function getDoorNearestActionPoint(
  door: Door,
  from: Vector3,
  _ownerPerspace: number = 0.35
): Vector3 {
  const candidates: Vector3[] = [];
  pushMeshUsePositions(door, candidates);

  if(!candidates.length && !door.transitionLine){
    door.generateTransitionLine?.();
  }
  if(!candidates.length && door.transitionLine){
    door.transitionLine.closestPointToPoint(from, true, _closest);
    _closest.z = door.position.z;
    candidates.push(_closest.clone());
  }

  if(!candidates.length){
    return preferWalkable(door.area, door.position);
  }

  const picked = pickNearestWalkable(door.area, from, candidates);
  if(picked){
    return picked;
  }

  // Last resort: nearest raw candidate to the caller (no snap)
  let best = candidates[0];
  let bestDist = from.distanceToSquared(best);
  for(let i = 1; i < candidates.length; i++){
    const d = from.distanceToSquared(candidates[i]);
    if(d < bestDist){
      bestDist = d;
      best = candidates[i];
    }
  }
  return best.clone();
}

/**
 * Placeable: mesh relative_use_position first; else ±facing offsets.
 */
export function getPlaceableNearestActionPoint(
  placeable: Placeable,
  from: Vector3,
  ownerPerspace: number = 0.35
): Vector3 {
  const candidates: Vector3[] = [];
  pushMeshUsePositions(placeable, candidates);

  if(!candidates.length){
    const origin = placeable.position;
    let forwardX = 0;
    let forwardY = 1;
    const container = (placeable as any).container;
    if(container?.matrix){
      forwardX = container.matrix.elements[4];
      forwardY = container.matrix.elements[5];
      const len = Math.sqrt(forwardX * forwardX + forwardY * forwardY) || 1;
      forwardX /= len;
      forwardY /= len;
    }else if(typeof placeable.getFacing === 'function'){
      const facing = placeable.getFacing();
      forwardX = Math.cos(facing);
      forwardY = Math.sin(facing);
    }

    const offset = Math.max(0.75, ownerPerspace + 0.4);
    candidates.push(new Vector3(
      origin.x + forwardX * offset,
      origin.y + forwardY * offset,
      origin.z
    ));
    candidates.push(new Vector3(
      origin.x - forwardX * offset,
      origin.y - forwardY * offset,
      origin.z
    ));
  }

  const picked = pickNearestWalkable(placeable.area, from, candidates);
  if(picked){
    return picked;
  }

  let best = candidates[0];
  let bestDist = from.distanceToSquared(best);
  for(let i = 1; i < candidates.length; i++){
    const d = from.distanceToSquared(candidates[i]);
    if(d < bestDist){
      bestDist = d;
      best = candidates[i];
    }
  }
  return best.clone();
}

/**
 * Nearest interact / bash approach point for doors & placeables; otherwise object origin.
 *
 * Combat approach has no surround / open-spot picker — creature attack
 * destinations are the target origin (arrive via Desired/MaxAttackRange);
 * doors/placeables use GetNearestActionPoint.
 */
export function getNearestActionPoint(
  target: GameObject,
  from: Vector3,
  owner?: GameObject
): Vector3 {
  const perspace = getPathPersonalSpace(owner as any);
  if(isDoor(target)){
    return getDoorNearestActionPoint(target as Door, from, perspace);
  }
  if(isPlaceable(target)){
    return getPlaceableNearestActionPoint(target as Placeable, from, perspace);
  }
  return target.position.clone();
}

/**
 * Attack-approach destination for `attacker` toward `target`.
 * Same as getNearestActionPoint — not a surround/best-slot search.
 */
export function getAttackApproachPoint(
  target: GameObject,
  attacker: GameObject
): Vector3 {
  return getNearestActionPoint(target, attacker.position, attacker);
}

/**
 * @deprecated Prefer getDoorNearestActionPoint / pickNearestWalkable.
 * Kept for callers that imported the mesh-only helper.
 */
export function getMeshNearestActionPoint(
  obj: GameObject,
  from: Vector3
): Vector3 | undefined {
  const candidates: Vector3[] = [];
  pushMeshUsePositions(obj, candidates);
  if(!candidates.length) return undefined;
  let best = candidates[0];
  let bestDist = from.distanceToSquared(best);
  for(let i = 1; i < candidates.length; i++){
    const d = from.distanceToSquared(candidates[i]);
    if(d < bestDist){
      bestDist = d;
      best = candidates[i];
    }
  }
  return best.clone();
}
