import { Vector3 } from "@math";
import type { Area } from "@engine/module/area/Area";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { getPathPersonalSpace } from "@engine/combat/attackRange";
import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { isSafeWalkPoint } from "@engine/pathfinding/safeWalkPoint";
import {
  getWalkHeightAt,
  hasWalkLineClear,
  WalkLineHitCode,
} from "@engine/pathfinding/walkLineClear";
import { isStaticWalkClearDetailed } from "@engine/pathfinding/staticWalkBlockers";
import { hasVisualLos } from "@engine/pathfinding/visualLos";
import { countPlayerVisibility } from "@engine/pathfinding/playerVisibility";

/**
 * Find a walkable stand/spawn point near a center, or a point less visible
 * to players for stealthy placement.
 *
 * Safe search: the center first, then square rings from 1 m out, one personal space apart.
 * Non-visible: prefers candidates with lower countPlayerVisibility; on total
 * failure writes (−1,−1,−1) and returns false (spawn aborts / retries).
 */

const _probe = new Vector3();
const _doorFrom = new Vector3();
const _doorTo = new Vector3();

/** Sentinel before any candidate has scored for player visibility. */
const NO_VISIBLE_CANDIDATE = 0x60;

/** Radius of the first ring round the center. */
const FIRST_RING = 1.0;

/**
 * Least distance between two tries. A creature with next to no personal space
 * and nowhere to stand would otherwise try millions of points.
 */
const MIN_SEARCH_STEP = 0.1;

function searchSpace(options: OpenWalkLocationOptions): number {
  return options.personalSpace || getPathPersonalSpace(options.owner) || 0.35;
}

export type OpenWalkLocationOptions = {
  /** Search radius (summon/encounter use 20). */
  radius?: number;
  /** Step / personal_space; defaults to owner appearance.perspace. */
  personalSpace?: number;
  /**
   * When true, require a clear direct line to the search center (walk-straight).
   * Dropped when nobody can stand on the center: off the walkmesh, or in a door.
   */
  requireLineOfSight?: boolean;
  /** Creature for perspace / creature-blocking tests. */
  owner?: GameObject;
  /**
   * When true, party members do not block isSafeWalkPoint.
   * Jump / safe-point checks leave this false by default.
   */
  allowPartyCreatures?: boolean;
  /** Extra test a candidate must pass (after the safe-point test). */
  accept?: (point: Vector3) => boolean;
};

/**
 * Snap Z to walkmesh height at the point.
 */
export function computeHeightAtPoint(
  area: Area | undefined,
  point: Vector3
): number {
  if(!area || !point) return point?.z ?? 0;
  const h = getWalkHeightAt(area, point);
  if(Number.isFinite(h)) return h;
  if(typeof area.getNearestWalkablePoint === 'function'){
    const nearest = area.getNearestWalkablePoint(point, 0.5);
    if(nearest) return nearest.z;
  }
  return point.z;
}

/**
 * True when the area has a walkmesh and the point is beside it. Nobody can
 * stand there at any height, so the costly height lookup can be skipped.
 */
function isOffWalkmesh(area: Area, point: Vector3): boolean {
  return !!area.walkFaces?.length && !area.isPointWalkable(point);
}

/** True when a door stands on the line. */
function doorBlocks(area: Area, from: Vector3, to: Vector3, personalSpace: number): boolean {
  return !!area.doors?.some((door) => {
    const hit = isStaticWalkClearDetailed(area, from, to, { personalSpace, skipMesh: true, onlyObjectId: door.id });
    return !hit.clear && hit.blockingObjectId === door.id;
  });
}

function tryCandidate(
  area: Area,
  center: Vector3,
  x: number,
  y: number,
  options: OpenWalkLocationOptions,
  out: Vector3,
  looseLine = false
): boolean {
  _probe.set(x, y, center.z);
  if(isOffWalkmesh(area, _probe)) return false;
  _probe.z = computeHeightAtPoint(area, _probe);

  if(!isSafeWalkPoint(area, _probe, options.owner, {
    allowPartyCreatures: options.allowPartyCreatures,
  })){
    return false;
  }

  if(options.accept && !options.accept(_probe)){
    return false;
  }

  if(options.requireLineOfSight){
    const line = hasWalkLineClear(area, _probe, center, {
      personalSpace: searchSpace(options),
      owner: options.owner,
      checkCreatures: false,
    });
    // Creatures on the line never matter. The left and right sides of a ring
    // only ask that the line stays inside the rooms and clear of doors.
    const accepted = looseLine
      ? line.code !== WalkLineHitCode.Fail
      : line.code === WalkLineHitCode.Ok || line.code === WalkLineHitCode.Creature;
    if(!accepted || doorBlocks(area, _probe, center, searchSpace(options))) return false;
  }

  out.copy(_probe);
  return true;
}

function searchRing(
  area: Area,
  center: Vector3,
  r: number,
  step: number,
  options: OpenWalkLocationOptions,
  out: Vector3
): boolean {
  const minX = center.x - r;
  const maxX = center.x + r;
  const minY = center.y - r;
  const maxY = center.y + r;

  for(let x = minX; x <= maxX + 1e-4; x += step){
    if(tryCandidate(area, center, x, minY, options, out)) return true;
    if(tryCandidate(area, center, x, maxY, options, out)) return true;
  }
  for(const x of [minX, maxX]){
    for(let y = minY + step; y <= maxY - step + 1e-4; y += step){
      if(tryCandidate(area, center, x, y, options, out, true)) return true;
    }
  }
  return false;
}

/** True when the center is on the walkmesh and no door touches it. */
function isCenterOpen(area: Area, center: Vector3, options: OpenWalkLocationOptions): boolean {
  if(typeof area.isPointWalkable === 'function' && !area.isPointWalkable(center)) return false;
  _doorFrom.set(center.x - 0.01, center.y - 0.01, center.z);
  _doorTo.set(center.x + 0.01, center.y + 0.01, center.z);
  return !doorBlocks(area, _doorFrom, _doorTo, searchSpace(options));
}

/**
 * Find a safe spawn/stand point near `center`.
 * @returns true and writes `out` on success; false leaves `out` as center (+height).
 */
export function findOpenWalkLocation(
  area: Area | undefined,
  center: Vector3,
  out: Vector3,
  options: OpenWalkLocationOptions = {}
): boolean {
  if(!area || !center || !out) return false;

  const radius = options.radius ?? 20;
  const step = Math.max(MIN_SEARCH_STEP, searchSpace(options));

  out.copy(center);
  out.z = computeHeightAtPoint(area, out);

  if(tryCandidate(area, center, center.x, center.y, options, out)){
    return true;
  }

  if(options.requireLineOfSight && !isCenterOpen(area, out, options)){
    options = { ...options, requireLineOfSight: false };
  }

  // TSL still looks round a center given no radius, starting one step out.
  if(radius <= 0 && GameState.GameKey === GameEngineType.TSL){
    const reach = Math.max(-radius, step);
    for(let r = step; r <= reach; r += step){
      if(searchRing(area, center, r, step, options, out)) return true;
    }
    return false;
  }

  for(let r = FIRST_RING; r < radius; r += step){
    if(searchRing(area, center, r, step, options, out)){
      return true;
    }
  }

  return false;
}

/**
 * Prefer a safe point with fewer player LOS hits (30 m + eye Z).
 * Candidates within 30 of center also need hasVisualLos from center.
 * On total failure sets out to (−1,−1,−1) and returns false.
 */
export function findHiddenWalkLocation(
  area: Area | undefined,
  center: Vector3,
  out: Vector3,
  options: OpenWalkLocationOptions = {}
): boolean {
  if(!area || !center || !out) return false;

  out.set(-1, -1, -1);
  const radius = options.radius ?? 20;
  const step = Math.max(0.25, options.personalSpace ?? getPathPersonalSpace(options.owner) ?? 0.35);
  const LOS_RANGE = 30.0;

  let bestScore = NO_VISIBLE_CANDIDATE;
  const candidate = new Vector3();

  const consider = (x: number, y: number, requireCenterLos: boolean): boolean => {
    _probe.set(x, y, center.z);
    if(isOffWalkmesh(area, _probe)) return false;
    _probe.z = computeHeightAtPoint(area, _probe);
    if(!isSafeWalkPoint(area, _probe, options.owner, {
      allowPartyCreatures: options.allowPartyCreatures,
    })) return false;

    if(requireCenterLos){
      const dx = center.x - _probe.x;
      const dy = center.y - _probe.y;
      const dz = center.z - _probe.z;
      if(dx * dx + dy * dy + dz * dz >= LOS_RANGE * LOS_RANGE) return false;
      if(!hasVisualLos(area, center, _probe)) return false;
    }

    const visible = countPlayerVisibility(area, _probe, bestScore);
    if(visible < bestScore){
      bestScore = visible;
      candidate.copy(_probe);
    }
    return visible === 0;
  };

  // Try center first (no center→self LOS gate)
  if(consider(center.x, center.y, false) && bestScore === 0){
    out.copy(candidate);
    return true;
  }

  // Expanding rings — personal-space step out to radius
  for(let r = step; r < radius; r += step){
    const minX = center.x - r;
    const maxX = center.x + r;
    const minY = center.y - r;
    const maxY = center.y + r;
    for(let x = minX; x <= maxX + 1e-4; x += step){
      if(consider(x, minY, true) && bestScore === 0){ out.copy(candidate); return true; }
      if(consider(x, maxY, true) && bestScore === 0){ out.copy(candidate); return true; }
    }
    for(let y = minY + step; y < maxY - 1e-4; y += step){
      if(consider(minX, y, true) && bestScore === 0){ out.copy(candidate); return true; }
      if(consider(maxX, y, true) && bestScore === 0){ out.copy(candidate); return true; }
    }
  }

  if(bestScore < NO_VISIBLE_CANDIDATE){
    out.copy(candidate);
    return true;
  }
  return false;
}
