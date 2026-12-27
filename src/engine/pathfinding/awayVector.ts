import { Vector3 } from "@math";
import type { Creature } from "@engine/module/creature/Creature";
import { getPathPersonalSpace } from "@engine/combat/attackRange";
import {
  hasWalkLineClear,
  WalkLineHitCode,
} from "@engine/pathfinding/walkLineClear";

/**
 * find away vector
 * Try 8 directions at 45° around the creature→threat axis, prefer 180°
 * (away), shorten each until the line there is clear, pick best by
 * distance-from-threat × angle weight.
 *
 * @file awayVector.ts
 */

const ANGLE_STEP = Math.PI / 4; // 0.7853982
/** multipliers: index 4 (180°) best, then ±135°, etc. */
const ANGLE_WEIGHT = [1, 4, 16, 64, 256, 64, 16, 4];

const _toward = new Vector3();
const _candidate = new Vector3();

function isLineClear(
  area: NonNullable<Creature["area"]>,
  owner: Creature,
  origin: Vector3,
  point: Vector3
): boolean {
  const hit = hasWalkLineClear(area, origin, point, {
    owner,
    personalSpace: getPathPersonalSpace(owner),
    allowPartyCreatures: false,
  });
  return hit.ok || hit.code === WalkLineHitCode.Ok;
}

/**
 * Compute flee destination at least ~`range` from `threat`.
 */
export function findAwayVector(
  creature: Creature,
  threat: Vector3,
  range: number
): Vector3 {
  const origin = creature.position;
  const area = creature.area;
  const out = origin.clone();

  _toward.set(threat.x - origin.x, threat.y - origin.y, 0);
  const len = Math.sqrt(_toward.x * _toward.x + _toward.y * _toward.y);
  if(len < 1e-4){
    _toward.set(1, 0, 0);
  }else{
    _toward.x /= len;
    _toward.y /= len;
  }

  const rangeSq = range * range;
  const startDistSq =
    (origin.x - threat.x) * (origin.x - threat.x) +
    (origin.y - threat.y) * (origin.y - threat.y) +
    (origin.z - threat.z) * (origin.z - threat.z);

  let bestScore = -1;

  for(let i = 0; i < 8; i++){
    const ang = i * ANGLE_STEP;
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    // Rotate toward-threat in XY
    const rx = _toward.x * c + _toward.y * s;
    const ry = _toward.y * c - _toward.x * s;
    const dx = rx * range;
    const dy = ry * range;

    _candidate.set(origin.x + dx, origin.y + dy, origin.z);

    // If still inside range of threat, push another range step 
    const dtx = threat.x - _candidate.x;
    const dty = threat.y - _candidate.y;
    const dtz = threat.z - _candidate.z;
    if(dtx * dtx + dty * dty + dtz * dtz < rangeSq){
      _candidate.x += dx;
      _candidate.y += dy;
    }

    const dest = _candidate.clone();
    if(area && !isLineClear(area, creature, origin, dest)){
      // Something is in the way: halve the distance until the line is clear.
      let cleared = false;
      for(let scale = 1.0; scale >= 0.005 && !cleared; scale *= 0.5){
        dest.set(origin.x + dx * scale, origin.y + dy * scale, origin.z);
        cleared = isLineClear(area, creature, origin, dest);
      }
      if(!cleared){
        continue;
      }
      // Never settle for a spot nearer the threat than the start.
      if(dest.distanceToSquared(threat) < startDistSq){
        continue;
      }
    }

    const distThreat = Math.sqrt(
      (dest.x - threat.x) * (dest.x - threat.x) +
      (dest.y - threat.y) * (dest.y - threat.y) +
      (dest.z - threat.z) * (dest.z - threat.z)
    );
    const score = distThreat * ANGLE_WEIGHT[i];
    if(score >= bestScore){
      bestScore = score;
      out.copy(dest);
    }
  }

  if(area?.getNearestWalkablePoint){
    return area.getNearestWalkablePoint(out, getPathPersonalSpace(creature));
  }
  return out;
}
