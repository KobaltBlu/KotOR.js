import { Matrix4, Quaternion, Vector3 } from "@math";
import { DEFAULT_FOV, type CameraKey, type CameraLook, type EaseName, type ActorClip, type ActorTrack, type CameraShot, type MachinimaSequence, type TagAim, type Vec3Tuple } from "@engine/machinima/MachinimaSequence";
import { isGameShot, shotAt, shotRanges } from "@engine/machinima/sequenceShots";

/**
 * Where a machinima camera is at a time in its sequence. Pure: tags are looked up
 * through the resolver passed in, so this runs (and is tested) without the game.
 *
 * @file cameraEval.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** World position of a tag now (and its look-at height applied by the caller's offset), or undefined when not found. */
export type TagResolver = (tag: string) => Vector3 | undefined;

export interface CameraPose {
  position: Vector3;
  quaternion: Quaternion;
  fov: number;
}

export function newPose(): CameraPose {
  return { position: new Vector3(), quaternion: new Quaternion(), fov: DEFAULT_FOV };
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

/** Keys `i` and `i + 1` share a time: the camera jumps there instead of moving. */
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
export function keyAimPoint(key: Pick<CameraKey, 'pos' | 'look'>, resolve: TagResolver | undefined, out: Vector3): Vector3 | undefined {
  const look = key.look as Record<string, unknown>;
  if ('point' in look) return v3(look.point as Vec3Tuple, out);
  if ('quat' in look) {
    const q = look.quat as number[];
    tmpQuat.set(q[0], q[1], q[2], q[3]).normalize();
    return out.copy(FORWARD).applyQuaternion(tmpQuat).multiplyScalar(QUAT_AIM_DISTANCE).add(v3(key.pos, tmpB));
  }
  if ('tag' in look) {
    return tagPoint(look as unknown as TagAim, resolve, out);
  }
  return undefined;
}

/** The point an aim at an object comes to, or undefined when it is not here. */
function tagPoint(aim: TagAim, resolve: TagResolver | undefined, out: Vector3): Vector3 | undefined {
  const found = resolve?.(aim.tag);
  if (!found) return undefined;
  out.copy(found);
  if (aim.offset) { out.x += aim.offset[0]; out.y += aim.offset[1]; out.z += aim.offset[2]; }
  return out;
}

/** Rotation for a camera at `eye` looking at `target`, Z up (looking straight up or down still turns cleanly). */
export function lookRotation(eye: Vector3, target: Vector3, out: Quaternion): Quaternion {
  if (eye.distanceToSquared(target) < 1e-10) return out;
  tmpMat.lookAt(eye, target, WORLD_UP);
  return out.setFromRotationMatrix(tmpMat);
}

const aimA = new Vector3();
const aimB = new Vector3();
const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;

/** The way a key looks now, as a fixed rotation or a point; null when it follows an object that is not here. */
export function settledLook(key: Pick<CameraKey, 'pos' | 'look'>, as: 'quat' | 'point', resolve?: TagResolver): CameraLook | null {
  if (as in key.look) return key.look;
  const at = keyAimPoint(key, resolve, new Vector3());
  if (!at) return null;
  if (as === 'point') return { point: [round(at.x, 3), round(at.y, 3), round(at.z, 3)] };
  const q = lookRotation(new Vector3(...key.pos), at, new Quaternion());
  return { quat: [round(q.x, 5), round(q.y, 5), round(q.z, 5), round(q.w, 5)] };
}

const quatA = new Quaternion();
const quatB = new Quaternion();

/** The move a shot is in at `t` seconds from its start: from key `i` to the next, `u` of the way (eased). */
export interface CameraMove { i: number; a: CameraKey; b?: CameraKey; u: number }

export function cameraMove(shot: CameraShot, t: number): CameraMove {
  const i = segmentIndex(shot.keys, t);
  const a = shot.keys[i];
  const b = shot.keys[i + 1];
  const span = b ? b.t - a.t : 0;
  return { i, a, b, u: b && span > 1e-9 ? ease(a.ease, (t - a.t) / span) : 0 };
}

/**
 * The camera's pose at time `t`, from the keys of the shot on screen: it holds
 * still before the first and after the last. Null when the game's own camera
 * films that shot, or there is no shot.
 */
export function evaluateCamera(
  sequence: Pick<MachinimaSequence, 'tracks' | 'interp'>,
  t: number,
  resolve?: TagResolver,
  out: CameraPose = newPose(),
): CameraPose | null {
  const range = shotAt(shotRanges(sequence), t);
  return range ? evaluateShot(sequence, range.shot, t - range.start, resolve, out) : null;
}

/** The camera's pose `into` seconds into a shot. Past its length it carries on, as it does under a transition. */
export function evaluateShot(
  sequence: Pick<MachinimaSequence, 'interp'>,
  shot: CameraShot,
  into: number,
  resolve?: TagResolver,
  out: CameraPose = newPose(),
): CameraPose | null {
  if (isGameShot(shot) || !shot.keys.length) return null;
  const { keys } = shot;
  const { i, a, b, u } = cameraMove(shot, into);

  // Position.
  if (!b || u <= 0) {
    v3(a.pos, out.position);
  } else if (u >= 1) {
    v3(b.pos, out.position);
  } else if (sequence.interp === 'linear') {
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
  const held = shot.aim ? tagPoint(shot.aim, resolve, aimA) : undefined;
  const lookA = a.look as Record<string, unknown>;
  const lookB = (b?.look ?? a.look) as Record<string, unknown>;
  if (held) {
    lookRotation(out.position, held, out.quaternion);
  } else if ('quat' in lookA && 'quat' in lookB) {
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
    if (aim) lookRotation(out.position, aim, out.quaternion);
  }

  // Roll around the view axis.
  const roll = (a.roll ?? 0) + (((b?.roll ?? a.roll) ?? 0) - (a.roll ?? 0)) * u;
  if (roll) out.quaternion.multiply(tmpQuat.setFromAxisAngle(ROLL_AXIS, roll * Math.PI / 180));
  return out;
}

/** What actors start doing after `prevT` and by `t`, in time order (nothing when time went backwards). Muted tracks are skipped. */
export function clipsDue(sequence: Pick<MachinimaSequence, 'tracks'>, prevT: number, t: number): Array<{ track: ActorTrack; clip: ActorClip }> {
  const due: Array<{ track: ActorTrack; clip: ActorClip }> = [];
  if (t < prevT) return due;
  for (const track of sequence.tracks) {
    if (track.kind !== 'actor' || track.muted) continue;
    for (const clip of track.clips) if (clip.t > prevT && clip.t <= t) due.push({ track, clip });
  }
  return due.sort((a, b) => a.clip.t - b.clip.t);
}
