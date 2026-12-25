import { Box3, Vector3 } from "@math";
import type { Area } from "@engine/module/area/Area";
import type { Creature } from "@engine/module/creature/Creature";
import type { Door } from "@engine/module/door/Door";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { AreaRoom } from "@engine/module/area/AreaRoom";
import type { OdysseyFace3 } from "@engine/render/odyssey";
import { getPathPersonalSpace, getCreaturePersonalSpace } from "@engine/combat/attackRange";
import {
  hasWalkLineClear,
  WalkLineHitCode,
  type WalkLineHit,
} from "@engine/pathfinding/walkLineClear";
import {
  probeDriveStepClear,
  type DriveStepClearOptions,
  type DriveStepClearResult,
} from "@engine/pathfinding/driveStepClear";
import {
  isCreatureCapsuleClear,
  type CreatureCapsuleClearResult,
} from "@engine/pathfinding/creatureCapsuleClear";
import { getWalkFaceGrid } from "@engine/pathfinding/WalkFaceGrid";
import {
  MovementHitKind,
  type MovementHit,
} from "@engine/movement/types";

export type { DriveStepClearResult, DriveStepClearOptions };
export {
  probeDriveStepClear,
  getDriveProbeCount,
  resetDriveProbeCount,
} from "@engine/pathfinding/driveStepClear";

/**
 * Passive area movement queries.
 * Answer "what would happen?" — never mutate creature position, blockers, timers,
 * path state, force vectors, or fire events.
 */

export type StaticMovementQueryOptions = {
  owner?: Creature;
  personalSpace?: number;
  allowPartyCreatures?: boolean;
  collectHitInfo?: boolean;
  /** Soft-clear door/placeable start overlap (PlayerControl escape). */
  softClearStartOverlap?: boolean;
};

export type CreatureMovementQueryOptions = {
  owner?: Creature;
  allowPartyCreatures?: boolean;
  softClearStartOverlap?: boolean;
};

const _fromLift = new Vector3();
const _toLift = new Vector3();
const _boxSample = new Vector3();

export function testWalkSegment(
  area: Area,
  from: Vector3,
  to: Vector3,
  options: StaticMovementQueryOptions = {}
): WalkLineHit {
  const perspace =
    options.personalSpace ??
    (options.owner ? getPathPersonalSpace(options.owner) : 0.5);
  return hasWalkLineClear(area, from, to, {
    owner: options.owner,
    personalSpace: perspace,
    checkCreatures: false,
    allowPartyCreatures: options.allowPartyCreatures ?? true,
    collectHitInfo: options.collectHitInfo,
    softClearStartOverlap: options.softClearStartOverlap,
  });
}

/**
 * Frame-step drive/WASD/follow clearance — thin probe (no plot-grade WLC).
 */
export function testDriveStepClear(
  area: Area,
  from: Vector3,
  to: Vector3,
  options: StaticMovementQueryOptions = {}
): DriveStepClearResult {
  const perspace =
    options.personalSpace ??
    (options.owner ? getPathPersonalSpace(options.owner) : 0.5);
  return probeDriveStepClear(area, from, to, {
    owner: options.owner,
    personalSpace: perspace,
    softClearStartOverlap: options.softClearStartOverlap,
    collectHitInfo: options.collectHitInfo !== false,
  });
}

/**
 * Static/non-walk + walkmesh corridor test (perspace). Creatures not included.
 */
export function testStaticMovement(
  area: Area,
  from: Vector3,
  to: Vector3,
  options: StaticMovementQueryOptions = {}
): { clear: boolean; hit?: MovementHit; walkHit: WalkLineHit } {
  const walkHit = testWalkSegment(area, from, to, options);
  if(walkHit.code === WalkLineHitCode.Ok){
    return { clear: true, walkHit };
  }
  const kind =
    walkHit.code === WalkLineHitCode.DetailedBlock
      ? MovementHitKind.Static
      : MovementHitKind.Walkmesh;
  const hit: MovementHit = {
    kind,
    objectId: walkHit.blockingObjectId,
    position: walkHit.clearPoint.clone(),
    distance: walkHit.clearT,
  };
  return { clear: false, hit, walkHit };
}

/**
 * Creature capsule overlap along a segment (creperspace + 0.01).
 */
export function testCreatureMovement(
  area: Area,
  from: Vector3,
  to: Vector3,
  options: CreatureMovementQueryOptions = {}
): { clear: boolean; hit?: MovementHit; raw: CreatureCapsuleClearResult } {
  const raw = isCreatureCapsuleClear(area, from, to, {
    owner: options.owner,
    allowPartyCreatures: options.allowPartyCreatures ?? false,
    softClearStartOverlap: options.softClearStartOverlap,
  });
  if(raw.clear){
    return { clear: true, raw };
  }
  let object: GameObject | undefined;
  if(raw.blockingCreatureId != null){
    object =
      area.creatures?.find((c) => c.id === raw.blockingCreatureId) ??
      undefined;
  }
  const hit: MovementHit = {
    kind: MovementHitKind.Creature,
    object,
    creatureId: raw.blockingCreatureId,
  };
  return { clear: false, hit, raw };
}

/**
 * Retail-style personal-space radii used by queries (do not normalize).
 */
export function getActorPathRadius(creature: Creature): number {
  return getPathPersonalSpace(creature);
}

export function getActorCreatureRadius(creature: Creature): number {
  return getCreaturePersonalSpace(creature);
}

export type DoorCrossingHit = {
  door: Door;
  linkedOpen: boolean;
};

/**
 * Descriptive door-crossing probe. Does not signal OnClicked.
 * Plane = perpendicular to door.transitionLine (same as GetDoorCrossed /
 * testTransitionLineCrosses) — not door.facing, which often points along
 * the wall rather than through the doorway.
 */
export function queryDoorCrossing(
  area: Area | undefined,
  from: Vector3,
  to: Vector3
): DoorCrossingHit | undefined {
  if(!area?.doors?.length) return undefined;
  const fromLift = _fromLift.set(from.x, from.y, from.z + 0.5);
  const toLift = _toLift.set(to.x, to.y, to.z + 0.5);
  const minX = Math.min(from.x, to.x);
  const maxX = Math.max(from.x, to.x);
  const minY = Math.min(from.y, to.y);
  const maxY = Math.max(from.y, to.y);

  for(let i = 0; i < area.doors.length; i++){
    const door = area.doors[i];
    const box = door?.box;
    if(!box) continue;
    if(maxX < box.min.x || minX > box.max.x) continue;
    if(maxY < box.min.y || minY > box.max.y) continue;
    if(!segmentHitsBox(fromLift, toLift, box)) continue;

    if(
      typeof door.segmentCrossesTransitionPlane === "function" &&
      !door.segmentCrossesTransitionPlane(
        fromLift.x,
        fromLift.y,
        toLift.x,
        toLift.y
      )
    ){
      continue;
    }

    const flags = (door.linkedToFlags | 0);
    const linkedModule = (door.getLinkedToModule?.() || "").trim();
    const linked = !!(linkedModule || flags === 1 || flags === 2);
    return {
      door,
      linkedOpen: !!(linked && door.isPassable?.()),
    };
  }
  return undefined;
}

function segmentHitsBox(
  a: Vector3,
  b: Vector3,
  box: Box3
): boolean {
  const mid = _boxSample;
  for(let i = 0; i <= 8; i++){
    const t = i / 8;
    mid.set(
      a.x + (b.x - a.x) * t,
      a.y + (b.y - a.y) * t,
      a.z + (b.z - a.z) * t
    );
    if(box.containsPoint(mid)) return true;
  }
  return false;
}

/**
 * Ground / nearest walkable sample. Pure relative to caller — returns a clone.
 */
export function findGround(
  area: Area | undefined,
  point: Vector3,
  personalSpace = 0.1
): Vector3 | undefined {
  if(!area?.getNearestWalkablePoint) return undefined;
  const h = area.getNearestWalkablePoint(point, personalSpace);
  return h ? h.clone() : undefined;
}

/** Pure room/face attachment at a point (CollisionManager finalize search). */
export type WalkableAttachment = {
  room: AreaRoom;
  face: OdysseyFace3;
  /** World Z for feet on the face (+ small bias, matches CM). */
  z: number;
};

const _attachClosest = new Vector3();

function faceAttachmentAt(
  room: AreaRoom,
  point: Vector3
): WalkableAttachment | undefined {
  const walkmesh = room.collisionManager?.walkmesh;
  const faces = walkmesh?.walkableFaces;
  if(!faces?.length) return undefined;
  // The first face in list order, found through the walkmesh's grid.
  const face = getWalkFaceGrid(walkmesh!, faces).findFace(point) as OdysseyFace3 | undefined;
  if(!face) return undefined;
  const tri = face.triangle;
  if(tri?.closestPointToPoint){
    tri.closestPointToPoint(point, _attachClosest);
    return { room, face, z: _attachClosest.z + 0.005 };
  }
  return { room, face, z: point.z };
}

/**
 * Find walkable room + face under `point` without mutating creatures.
 * Prefers `preferRoom` (current attachment), then scans other area rooms.
 */
export function findWalkableAttachmentAt(
  area: Area | undefined,
  point: Vector3,
  preferRoom?: AreaRoom | null
): WalkableAttachment | undefined {
  if(!area?.rooms?.length || !point) return undefined;

  if(preferRoom){
    const hit = faceAttachmentAt(preferRoom, point);
    if(hit) return hit;
  }

  for(let i = 0, il = area.rooms.length; i < il; i++){
    const room = area.rooms[i];
    if(!room || room === preferRoom) continue;
    const hit = faceAttachmentAt(room, point);
    if(hit) return hit;
  }
  return undefined;
}

export { WalkLineHitCode };
