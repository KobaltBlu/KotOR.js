import { Matrix4, Quaternion, Vector3 } from "@math";
import { DEFAULT_FOV, type CameraKey, type EaseName, type MachinimaCue, type MachinimaTrack, type Vec3Tuple } from "@engine/machinima/MachinimaTrack";
import { shotAt, shotRanges } from "@engine/machinima/trackShots";

/**
 * Where a machinima camera is at a time on its track. Pure: tags are looked up
 * through the resolver passed in, so this runs (and is tested) without the game.
 *
 * @file trackEval.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** World position of a tag now (and its look-at height applied by the caller's offset), or undefined when not found. */
export type TagResolver = (tag: string) => Vector3 | undefined;

export interface CameraPose {
  position: Vector3;
  quaternion: Quaternion;
  fov: number;
  /** Index of the key the time falls after. */
  segment: number;
}

/** A lookAtTag cue in force: aim at `point` with this much weight (0 = the keys' aim, 1 = the cue's). */
export interface LookOverride {
  point: Vector3;
  weight: number;
}

export const WORLD_UP = Object.freeze(new Vector3(0, 0, 1));
/** Distance ahead of a rotation-only key to treat as its aim point when blending with look-at keys. */
const QUAT_AIM_DISTANCE = 10;

export function ease(name: EaseName | undefined, u: number): number {
  const x = u <= 0 ? 0 : u >= 1 ? 1 : u;
  switch (name) {
    case 'in': return x * x * x;
    case 'out': { const v = 1 - x; return 1 - v * v * v; }
    case 'inOut': return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    case 'smooth': return x * x * (3 - 2 * x);
    case 'hold': return x >= 1 ? 1 : 0;
    case 'linear':
    default: return x;
  }
}

/** Index of the last key at or before `t` (the later of keys sharing a time, so equal times cut). */
export function segmentIndex(keys: readonly CameraKey[], t: number): number {
  let lo = 0;
  let hi = keys.length - 1;
  if (t < keys[0].t) return 0;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (keys[mid].t <= t) lo = mid; else hi = mid - 1;
  }
  return lo;
}

const tmpA = new Vector3();
const tmpB = new Vector3();

function hermite(x0: number, x1: number, x2: number, x3: number, dt0: number, dt1: number, dt2: number, u: number): number {
  // Non-uniform Catmull-Rom as a cubic Hermite between x1 and x2 (centripetal when dt = |Δp|^0.5).
  let t1 = (x1 - x0) / dt0 - (x2 - x0) / (dt0 + dt1) + (x2 - x1) / dt1;
  let t2 = (x2 - x1) / dt1 - (x3 - x1) / (dt1 + dt2) + (x3 - x2) / dt2;
  t1 *= dt1;
  t2 *= dt1;
  const c2 = -3 * x1 + 3 * x2 - 2 * t1 - t2;
  const c3 = 2 * x1 - 2 * x2 + t1 + t2;
  return x1 + t1 * u + c2 * u * u + c3 * u * u * u;
}

/** Centripetal Catmull-Rom between p1 and p2; passes through both. */
export function catmullRom(p0: Vector3, p1: Vector3, p2: Vector3, p3: Vector3, u: number, out: Vector3): Vector3 {
  let dt0 = Math.pow(p0.distanceToSquared(p1), 0.25);
  let dt1 = Math.pow(p1.distanceToSquared(p2), 0.25);
  let dt2 = Math.pow(p2.distanceToSquared(p3), 0.25);
  if (dt1 < 1e-4) dt1 = 1.0;
  if (dt0 < 1e-4) dt0 = dt1;
  if (dt2 < 1e-4) dt2 = dt1;
  return out.set(
    hermite(p0.x, p1.x, p2.x, p3.x, dt0, dt1, dt2, u),
    hermite(p0.y, p1.y, p2.y, p3.y, dt0, dt1, dt2, u),
    hermite(p0.z, p1.z, p2.z, p3.z, dt0, dt1, dt2, u),
  );
}

/** Keys `i` and `i + 1` share a time: the track cuts there instead of moving. */
export function isCut(keys: readonly CameraKey[], i: number): boolean {
  const next = keys[i + 1];
  return !!next && next.t - keys[i].t <= 1e-6;
}

const v3 = (t: Vec3Tuple, out = new Vector3()): Vector3 => out.set(t[0], t[1], t[2]);

function keyPosition(keys: readonly CameraKey[], i: number, out: Vector3): Vector3 {
  return v3(keys[Math.max(0, Math.min(keys.length - 1, i))].pos, out);
}

const tmpMat = new Matrix4();
const tmpQuat = new Quaternion();
const FORWARD = Object.freeze(new Vector3(0, 0, -1));
const ROLL_AXIS = Object.freeze(new Vector3(0, 0, 1));

/** The point a key aims at; rotation-only keys aim a fixed distance ahead of their position. */
export function keyAimPoint(key: CameraKey, resolve: TagResolver | undefined, out: Vector3): Vector3 | undefined {
  const look = key.look as Record<string, unknown>;
  if ('point' in look) return v3(look.point as Vec3Tuple, out);
  if ('quat' in look) {
    const q = look.quat as number[];
    tmpQuat.set(q[0], q[1], q[2], q[3]).normalize();
    return out.copy(FORWARD).applyQuaternion(tmpQuat).multiplyScalar(QUAT_AIM_DISTANCE).add(v3(key.pos, tmpB));
  }
  if ('tag' in look) {
    const found = resolve?.(look.tag as string);
    if (!found) return undefined;
    out.copy(found);
    const offset = look.offset as Vec3Tuple | undefined;
    if (offset) { out.x += offset[0]; out.y += offset[1]; out.z += offset[2]; }
    return out;
  }
  return undefined;
}

/** Rotation for a camera at `eye` looking at `target`, Z up (looking straight up or down still turns cleanly). */
export function lookRotation(eye: Vector3, target: Vector3, out: Quaternion): Quaternion {
  if (eye.distanceToSquared(target) < 1e-10) return out;
  tmpMat.lookAt(eye, target, WORLD_UP);
  return out.setFromRotationMatrix(tmpMat);
}

const aimA = new Vector3();
const aimB = new Vector3();
const quatA = new Quaternion();
const quatB = new Quaternion();

/**
 * The camera's pose at time `t`. Only the keys of the shot on screen count,
 * and the camera holds still before the first and after the last of them.
 */
export function evaluateCamera(
  track: MachinimaTrack,
  t: number,
  resolve?: TagResolver,
  override?: LookOverride,
  out: CameraPose = { position: new Vector3(), quaternion: new Quaternion(), fov: DEFAULT_FOV, segment: 0 },
): CameraPose {
  const shot = track.shots?.length ? shotAt(shotRanges(track), t) : undefined;
  const base = Math.max(0, shot?.first ?? 0);
  const keys = shot && shot.first >= 0 ? track.cameraKeys.slice(shot.first, shot.last + 1) : track.cameraKeys;
  const i = segmentIndex(keys, t);
  const a = keys[i];
  const b = keys[i + 1];
  const span = b ? b.t - a.t : 0;
  const u = b && span > 1e-9 ? ease(a.ease, (t - a.t) / span) : 0;
  out.segment = base + i;

  // Position.
  if (!b || u <= 0) {
    v3(a.pos, out.position);
  } else if (u >= 1) {
    v3(b.pos, out.position);
  } else if (track.interp === 'linear') {
    out.position.lerpVectors(v3(a.pos, tmpA), v3(b.pos, tmpB), u);
  } else {
    const p1 = keyPosition(keys, i, new Vector3());
    const p2 = keyPosition(keys, i + 1, new Vector3());
    // Ends extrapolate so the curve leaves the first key and reaches the last along the line between them.
    // A cut (two keys at one time) is an end too: the shots on either side never bend toward each other.
    const p0 = i > 0 && !isCut(keys, i - 1) ? keyPosition(keys, i - 1, new Vector3()) : p1.clone().multiplyScalar(2).sub(p2);
    const p3 = i + 2 < keys.length && !isCut(keys, i + 1) ? keyPosition(keys, i + 2, new Vector3()) : p2.clone().multiplyScalar(2).sub(p1);
    catmullRom(p0, p1, p2, p3, u, out.position);
  }

  // Field of view.
  const fovA = a.fov ?? DEFAULT_FOV;
  const fovB = b ? (b.fov ?? DEFAULT_FOV) : fovA;
  out.fov = fovA + (fovB - fovA) * u;

  // Rotation: two rotation-only keys slerp; anything else blends aim points and looks at the blend.
  const lookA = a.look as Record<string, unknown>;
  const lookB = (b?.look ?? a.look) as Record<string, unknown>;
  if ('quat' in lookA && 'quat' in lookB && !override?.weight) {
    const qa = lookA.quat as number[];
    const qb = lookB.quat as number[];
    quatA.set(qa[0], qa[1], qa[2], qa[3]).normalize();
    quatB.set(qb[0], qb[1], qb[2], qb[3]).normalize();
    out.quaternion.slerpQuaternions(quatA, quatB, b ? u : 0);
  } else {
    const pa = keyAimPoint(a, resolve, aimA);
    const pb = b ? keyAimPoint(b, resolve, aimB) : undefined;
    let aim: Vector3 | undefined;
    if (pa && pb) aim = pa.lerp(pb, u);
    else aim = pa ?? pb;
    if (override && override.weight > 0) {
      aim = aim ? aim.lerp(override.point, Math.min(1, override.weight)) : aimA.copy(override.point);
    }
    if (aim) lookRotation(out.position, aim, out.quaternion);
  }

  // Roll around the view axis.
  const roll = (a.roll ?? 0) + (((b?.roll ?? a.roll) ?? 0) - (a.roll ?? 0)) * u;
  if (roll) out.quaternion.multiply(tmpQuat.setFromAxisAngle(ROLL_AXIS, roll * Math.PI / 180));
  return out;
}

/** Indices of cues with prevT < cue.t ≤ t, in order (none when time went backwards). */
export function cuesDue(cues: readonly MachinimaCue[] | undefined, prevT: number, t: number): number[] {
  const due: number[] = [];
  if (!cues || t < prevT) return due;
  for (let i = 0; i < cues.length; i++) {
    const ct = cues[i].t;
    if (ct > prevT && ct <= t) due.push(i);
  }
  return due;
}
