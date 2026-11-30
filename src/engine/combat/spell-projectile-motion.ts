import { Vector3 } from "@math";
import { ProjectilePath } from "@core/enums/combat/ProjectilePath";
import { SPELL_PROJECTILE_PATH6_EXTRA_MS } from "@engine/combat/spell-projectile-time";

/**
 * Client spell-projectile motion samples for the paths SpellCastInstance uses.
 *
 * Path 6 (spiral): approach then 2500ms collapsing orbit near dest.
 * Path 11 (grenade): a lob to 80% of the chord, then three hops along the ground.
 * Path 2 / 8: ballistic with gravity-style arc.
 * Path 3: high ballistic (+30 mid peak).
 * Path 1 / default: linear lerp (homing / bolt).
 *
 * @file spell-projectile-motion.ts
 */

const _tmp = new Vector3();

/**
 * Sample world position along a spell projectile path.
 * @param t - 0 at launch, 1 at impact
 * @param spiralSign - ±1 lateral spiral handedness (rand bit); path 6 only
 */
export function sampleSpellProjectilePosition(
  pathType: number,
  origin: Vector3,
  dest: Vector3,
  t: number,
  out: Vector3 = new Vector3(),
  opts: { totalMs?: number; spiralSign?: number; grenadeWaypoints?: readonly GrenadeWaypoint[] } = {}
): Vector3 {
  const u = Math.min(1, Math.max(0, t));
  const path = pathType | 0;
  const totalMs = Math.max(1, opts.totalMs | 0);
  const sign = (opts.spiralSign | 0) === 0 ? 1 : Math.sign(opts.spiralSign);

  switch(path){
    case ProjectilePath.SPIRAL:
    case 6:
      return sampleSpiral(origin, dest, u, totalMs, sign, out);
    case ProjectilePath.GRENADE:
    case 11: {
      const waypoints = opts.grenadeWaypoints || planGrenadeFlight(origin, dest, totalMs);
      sampleGrenadeFlight(origin, waypoints, u * totalMs, out);
      return out;
    }
    case ProjectilePath.BOUNCE:
    case 8:
    case ProjectilePath.BALLISTIC:
    case 2:
      return sampleBallistic(origin, dest, u, out, 2.5);
    case ProjectilePath.HIGH_BALLISTIC:
    case 3:
      return sampleHighBallistic(origin, dest, u, out);
    case ProjectilePath.HOMING:
    case 1:
    default:
      return out.lerpVectors(origin, dest, u);
  }
}

/**
 * Path 6: travel for (totalMs - 2500), then spiral hang of 2500ms near dest.
 * Lateral offset magnitude ~2 matches observed spiral behavior.
 */
function sampleSpiral(
  origin: Vector3,
  dest: Vector3,
  t: number,
  totalMs: number,
  sign: number,
  out: Vector3
): Vector3 {
  const hangMs = Math.min(SPELL_PROJECTILE_PATH6_EXTRA_MS, totalMs);
  const hangT = hangMs / totalMs;
  const travelT = Math.max(0.05, 1 - hangT);

  // Horizontal perpendicular (spiral lateral axis)
  const dx = dest.x - origin.x;
  const dy = dest.y - origin.y;
  let px = -dy;
  let py = dx;
  const plen = Math.hypot(px, py);
  if(plen > 1e-5){
    px = (px / plen) * sign;
    py = (py / plen) * sign;
  }else{
    px = 0;
    py = sign;
  }

  if(t < travelT){
    const u = t / travelT;
    out.lerpVectors(origin, dest, u);
    // Modest lob during the approach leg (visual throw, not spiral)
    const dist = origin.distanceTo(dest);
    out.z += Math.sin(u * Math.PI) * Math.min(2.5, dist * 0.12);
    return out;
  }

  // Spiral hang: orbit while collapsing onto dest
  const s = (t - travelT) / Math.max(1e-6, hangT);
  const radius = 2 * (1 - s);
  const angle = s * Math.PI * 2;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  out.copy(dest);
  out.x += (px * cos - py * sin) * radius;
  out.y += (px * sin + py * cos) * radius;
  // Settle from approach peak toward dest.z
  const approachPeak = Math.min(2.5, origin.distanceTo(dest) * 0.12);
  out.z += approachPeak * (1 - s) * 0.25;
  return out;
}

/**
 * Whether a projectile turns to face its direction of travel. Only spells
 * whose projorientation is "target" or "path" do; the rest (grenades among
 * them) keep the facing they were spawned with.
 */
export function spellProjectileFacesFlight(projorientation: unknown): boolean {
  const value = String(projorientation ?? '').trim().toLowerCase();
  return value === 'target' || value === 'path';
}

/** Where the grenade touches down, as fractions of the throw chord. */
export const GRENADE_WAYPOINT_CHORD = [0.8, 0.9, 0.95, 1.0] as const;
/** Share of the flight time spent on each leg (lob, then three hops). */
export const GRENADE_LEG_TIME = [0.6, 0.2, 0.1, 0.1] as const;
/** Downward acceleration on every leg, in metres per second squared. */
export const GRENADE_GRAVITY = 9.81;

export interface GrenadeWaypoint {
  position: Vector3;
  durationMs: number;
  /** Walkmesh surface under the waypoint (grenadesnd row), -1 when none. */
  surfaceId: number;
}

/** Ground height and surface under an x/y point, or undefined off the walkmesh. */
export type GrenadeGroundProbe = (x: number, y: number) => { z: number; surfaceId: number } | undefined;

/**
 * Plan a path 11 throw: a long lob to 80% of the chord, then hops to 90%,
 * 95% and the target, each waypoint dropped onto the ground under it.
 * If any waypoint has no ground (or there is no probe), the grenade flies
 * one arc straight to the target instead.
 */
export function planGrenadeFlight(
  origin: Vector3,
  dest: Vector3,
  totalMs: number,
  probe?: GrenadeGroundProbe
): GrenadeWaypoint[] {
  const total = Math.max(1, totalMs | 0);
  if(probe){
    const waypoints: GrenadeWaypoint[] = [];
    for(let i = 0; i < GRENADE_WAYPOINT_CHORD.length; i++){
      const point = new Vector3().lerpVectors(origin, dest, GRENADE_WAYPOINT_CHORD[i]);
      const ground = probe(point.x, point.y);
      if(!ground){
        waypoints.length = 0;
        break;
      }
      point.z = ground.z;
      waypoints.push({
        position: point,
        durationMs: Math.trunc(total * GRENADE_LEG_TIME[i]),
        surfaceId: ground.surfaceId,
      });
    }
    if(waypoints.length) return waypoints;
  }
  return [{ position: dest.clone(), durationMs: total, surfaceId: -1 }];
}

/**
 * Position along a planned grenade flight. Each leg is a gravity arc between
 * its end points. Returns the leg index, or waypoints.length once landed.
 */
export function sampleGrenadeFlight(
  origin: Vector3,
  waypoints: readonly GrenadeWaypoint[],
  elapsedMs: number,
  out: Vector3
): number {
  let from = origin;
  let remaining = Math.max(0, elapsedMs);
  for(let i = 0; i < waypoints.length; i++){
    const leg = waypoints[i];
    const legMs = Math.max(0, leg.durationMs);
    if(remaining < legMs){
      const d = legMs / 1000;
      const s = remaining / 1000;
      out.lerpVectors(from, leg.position, s / d);
      out.z += 0.5 * GRENADE_GRAVITY * s * (d - s);
      return i;
    }
    remaining -= legMs;
    from = leg.position;
  }
  out.copy(waypoints.length ? waypoints[waypoints.length - 1].position : origin);
  return waypoints.length;
}

/** Path 2 ballistic — gravity-style arc (accel −9.81 in VelAndAccel). */
function sampleBallistic(
  origin: Vector3,
  dest: Vector3,
  t: number,
  out: Vector3,
  peakScale: number
): Vector3 {
  out.lerpVectors(origin, dest, t);
  const dist = origin.distanceTo(dest);
  out.z += Math.sin(t * Math.PI) * Math.min(peakScale, dist * 0.2);
  return out;
}

/**
 * Path 3 high ballistic — raises mid waypoint +30 on first half.
 */
function sampleHighBallistic(
  origin: Vector3,
  dest: Vector3,
  t: number,
  out: Vector3
): Vector3 {
  if(t <= 0.5){
    const u = t * 2;
    _tmp.set(dest.x, dest.y, dest.z + 30);
    out.lerpVectors(origin, _tmp, u);
  }else{
    const u = (t - 0.5) * 2;
    _tmp.set(dest.x, dest.y, dest.z + 30);
    out.lerpVectors(_tmp, dest, u);
  }
  return out;
}

/** Build mid control point for legacy QuadraticBezier callers (broadcast helper). */
export function spellProjectileBezierMid(
  pathType: number,
  origin: Vector3,
  dest: Vector3,
  out: Vector3 = new Vector3()
): Vector3 {
  out.lerpVectors(origin, dest, 0.5);
  const path = pathType | 0;
  if(path === ProjectilePath.HIGH_BALLISTIC || path === 3){
    out.z += 30;
  }else if(
    path === ProjectilePath.GRENADE || path === 11 ||
    path === ProjectilePath.BOUNCE || path === 8 ||
    path === ProjectilePath.BALLISTIC || path === 2
  ){
    out.z += Math.min(2.5, origin.distanceTo(dest) * 0.15);
  }else if(path === ProjectilePath.SPIRAL || path === 6){
    out.z += Math.min(2.5, origin.distanceTo(dest) * 0.15);
  }else{
    out.z += 2;
  }
  return out;
}
