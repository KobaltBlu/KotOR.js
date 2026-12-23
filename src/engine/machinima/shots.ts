import type {
  ActorClip, CameraKey, CameraLook, CameraShot, EaseName, MachinimaMark, MachinimaOptions, MachinimaSequence, New, Vec3Tuple,
} from "@engine/machinima/MachinimaSequence";
import { fitSequence } from "@engine/machinima/tracks";
import type { GraphicsOverrides } from "@engine/machinima/graphicsOverrides";

/**
 * Camera moves built from a few numbers: dolly, orbit, crane, dolly zoom,
 * fly-through, reveal and static holds. Each returns a `Shot` (keys timed from
 * 0); `buildSequence` puts them end to end in a sequence. Pure, so presets and devtools sessions use the same maths.
 *
 * Angles are degrees on the ground plane: 0 looks along +X, 90 along +Y.
 *
 * @file shots.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export interface Shot {
  /** Length in seconds. */
  duration: number;
  /** Keys timed from 0 to `duration`. */
  keys: Array<New<CameraKey>>;
  /** The game's own camera films it (see gameCamera). */
  camera?: 'game';
}

/** Where a shot aims: a world point, a tag (`{tag, offset}`), or a full look. */
export type Aim = Vec3Tuple | CameraLook;

const DEG = Math.PI / 180;
const round = (n: number): number => Math.round(n * 1000) / 1000;
const vec = (v: Vec3Tuple): Vec3Tuple => [round(v[0]), round(v[1]), round(v[2])];

function look(aim: Aim): CameraLook {
  if (Array.isArray(aim)) return { point: vec(aim as Vec3Tuple) };
  return aim;
}

/** A point `distance` from `center` toward compass angle `deg`, at height `z` above the centre. */
export function around(center: Vec3Tuple, deg: number, distance: number, z = 0): Vec3Tuple {
  return [center[0] + Math.cos(deg * DEG) * distance, center[1] + Math.sin(deg * DEG) * distance, center[2] + z];
}

function lerp3(a: Vec3Tuple, b: Vec3Tuple, u: number): Vec3Tuple {
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
}

function key(t: number, pos: Vec3Tuple, aim: Aim, fov?: number, ease?: EaseName, roll?: number): New<CameraKey> {
  const k: New<CameraKey> = { t: round(t), pos: vec(pos), look: look(aim) };
  if (fov !== undefined) k.fov = round(fov);
  if (ease && ease !== 'linear') k.ease = ease;
  if (roll) k.roll = round(roll);
  return k;
}

export interface DollyShot {
  from: Vec3Tuple;
  to: Vec3Tuple;
  /** What the camera watches the whole way (it pans to keep it framed). */
  look: Aim;
  /** Aim at the end instead, for a move that also pans across the scene. */
  lookEnd?: Aim;
  duration: number;
  fov?: number;
  fovEnd?: number;
  /** Default `inOut`: eases away and settles. */
  ease?: EaseName;
  roll?: number;
  rollEnd?: number;
}

/** A straight camera move (dolly in/out, truck past, push). */
export function dolly(s: DollyShot): Shot {
  return {
    duration: s.duration,
    keys: [
      key(0, s.from, s.look, s.fov, s.ease ?? 'inOut', s.roll),
      key(s.duration, s.to, s.lookEnd ?? s.look, s.fovEnd ?? s.fov, undefined, s.rollEnd ?? s.roll),
    ],
  };
}

export interface OrbitShot {
  /** The point circled (and looked at, plus `lookHeight`). */
  center: Vec3Tuple;
  radius: number;
  /** Radius at the end, for a spiral in or out. */
  radiusEnd?: number;
  /** Camera height above the centre. */
  height: number;
  heightEnd?: number;
  /** Compass angle the camera starts at. */
  fromDeg: number;
  /** Degrees travelled; negative goes clockwise. */
  sweepDeg: number;
  duration: number;
  /** Look this far above the centre. */
  lookHeight?: number;
  fov?: number;
  fovEnd?: number;
  /** Look at a tag instead of the centre (the camera still circles the centre). */
  look?: Aim;
  /** `linear` (default) keeps the speed even; `inOut` starts and stops gently. */
  ease?: 'linear' | 'inOut';
}

/** A circle (or spiral) around a point. Keys every 20° at most so the curve stays round. */
export function orbit(s: OrbitShot): Shot {
  const steps = Math.max(2, Math.ceil(Math.abs(s.sweepDeg) / 20));
  const keys: Array<New<CameraKey>> = [];
  const target: Aim = s.look ?? [s.center[0], s.center[1], s.center[2] + (s.lookHeight ?? 0)];
  for (let i = 0; i <= steps; i++) {
    const lin = i / steps;
    // inOut: place keys along a smooth time curve, so the angle eases while every segment stays linear.
    const u = s.ease === 'inOut' ? lin * lin * (3 - 2 * lin) : lin;
    const radius = s.radius + ((s.radiusEnd ?? s.radius) - s.radius) * u;
    const height = s.height + ((s.heightEnd ?? s.height) - s.height) * u;
    const fov = s.fov === undefined ? undefined : s.fov + ((s.fovEnd ?? s.fov) - s.fov) * u;
    keys.push(key(s.duration * lin, around(s.center, s.fromDeg + s.sweepDeg * u, radius, height), target, fov));
  }
  return { duration: s.duration, keys };
}

export interface CraneShot {
  /** Where the camera starts. */
  from: Vec3Tuple;
  /** Metres to rise (negative to descend). */
  rise: number;
  /** Optional sideways/forward travel while rising. */
  travel?: Vec3Tuple;
  look: Aim;
  lookEnd?: Aim;
  duration: number;
  fov?: number;
  fovEnd?: number;
}

/** A vertical rise or drop, optionally tilting from one aim to another (the classic crane-up reveal). */
export function crane(s: CraneShot): Shot {
  const t = s.travel ?? [0, 0, 0];
  const to: Vec3Tuple = [s.from[0] + t[0], s.from[1] + t[1], s.from[2] + s.rise + t[2]];
  return dolly({ from: s.from, to, look: s.look, lookEnd: s.lookEnd, duration: s.duration, fov: s.fov, fovEnd: s.fovEnd, ease: 'inOut' });
}

export interface DollyZoomShot {
  /** The subject, which stays the same size on screen. */
  subject: Vec3Tuple;
  /** Compass angle from the subject to the camera. */
  deg: number;
  /** Camera distance at the start and end. */
  fromDistance: number;
  toDistance: number;
  /** Height of the frame at the subject, in metres (2 = a person head to knee). */
  frameHeight: number;
  /** Camera height above the subject point. */
  height?: number;
  duration: number;
  steps?: number;
}

/** Vertical field of view (degrees) that frames `frameHeight` metres at `distance`. */
export function fovFor(frameHeight: number, distance: number): number {
  return 2 * Math.atan(frameHeight / (2 * Math.max(0.01, distance))) / DEG;
}

/**
 * The "vertigo" shot: the camera moves while the zoom works against it, so the
 * subject holds its size and the background stretches or squeezes behind it.
 */
export function dollyZoom(s: DollyZoomShot): Shot {
  const steps = s.steps ?? 8;
  const keys: Array<New<CameraKey>> = [];
  for (let i = 0; i <= steps; i++) {
    const lin = i / steps;
    const u = lin * lin * (3 - 2 * lin);
    const distance = s.fromDistance + (s.toDistance - s.fromDistance) * u;
    const fov = Math.min(150, Math.max(5, fovFor(s.frameHeight, distance)));
    keys.push(key(s.duration * lin, around(s.subject, s.deg, distance, s.height ?? 0), s.subject, fov));
  }
  return { duration: s.duration, keys };
}

export interface FlyThroughShot {
  /** Points the camera passes through, in order. */
  path: Vec3Tuple[];
  duration: number;
  /** Look at this instead of along the path. */
  look?: Aim;
  fov?: number;
  /** Bank into turns by up to this many degrees. */
  bank?: number;
}

/**
 * A flight along a path, looking where it is going (or at `look`). Time is
 * shared out by distance so the speed stays even.
 */
export function flyThrough(s: FlyThroughShot): Shot {
  const path = s.path;
  if (path.length < 2) throw new Error('flyThrough needs at least two points');
  const lengths = [0];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    lengths.push(lengths[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
  }
  const total = lengths[lengths.length - 1] || 1;
  const keys = path.map((p, i) => {
    let aim: Aim;
    if (s.look) aim = s.look;
    else if (i < path.length - 1) aim = lerp3(p, path[i + 1], 2);
    else aim = lerp3(path[i - 1], p, 3);
    let roll = 0;
    if (s.bank && i > 0 && i < path.length - 1) {
      const a = path[i - 1], b = path[i + 1];
      const h1 = Math.atan2(p[1] - a[1], p[0] - a[0]);
      const h2 = Math.atan2(b[1] - p[1], b[0] - p[0]);
      let turn = h2 - h1;
      while (turn > Math.PI) turn -= 2 * Math.PI;
      while (turn < -Math.PI) turn += 2 * Math.PI;
      roll = Math.max(-s.bank, Math.min(s.bank, -turn / DEG));
    }
    return key(s.duration * lengths[i] / total, p, aim, s.fov, undefined, roll);
  });
  return { duration: s.duration, keys };
}

export interface HoldShot {
  pos: Vec3Tuple;
  look: Aim;
  duration: number;
  fov?: number;
  /** A slow creep over the shot, so a "static" shot still breathes. */
  drift?: Vec3Tuple;
}

/** A locked-off shot, with an optional slow drift. */
export function hold(s: HoldShot): Shot {
  const d = s.drift ?? [0, 0, 0];
  return dolly({ from: s.pos, to: [s.pos[0] + d[0], s.pos[1] + d[1], s.pos[2] + d[2]], look: s.look, duration: s.duration, fov: s.fov, ease: 'linear' });
}

/** A shot filmed by the game's own camera, for as long as it says. */
export function gameCamera(duration: number): Shot {
  return { duration, keys: [], camera: 'game' };
}

export interface SequenceSpec {
  name: string;
  description?: string;
  module?: string;
  mark?: MachinimaMark;
  /** One shot, or several end to end with a cut between them. */
  shots: Shot | Shot[];
  /** What each object does, by its tag. */
  actors?: Record<string, New<ActorClip>[]>;
  graphics?: GraphicsOverrides;
  options?: Partial<MachinimaOptions>;
}

export function buildSequence(spec: SequenceSpec): MachinimaSequence {
  const shots = [spec.shots].flat().map((shot) => ({
    length: shot.duration, keys: shot.keys, ...(shot.camera ? { camera: shot.camera } : {}),
  }) as unknown as CameraShot);
  const sequence: MachinimaSequence = {
    version: 2,
    name: spec.name,
    interp: 'catmullrom',
    tracks: [
      { id: '', kind: 'camera', shots },
      ...Object.entries(spec.actors ?? {}).map(([tag, clips]) => ({ id: '', kind: 'actor' as const, tag, clips: clips as ActorClip[] })),
    ],
  };
  if (spec.description) sequence.description = spec.description;
  if (spec.module) sequence.module = spec.module;
  if (spec.mark) sequence.mark = spec.mark;
  if (spec.graphics) sequence.graphics = { ...spec.graphics };
  if (spec.options) sequence.options = { ...spec.options };
  fitSequence(sequence);
  return sequence;
}
