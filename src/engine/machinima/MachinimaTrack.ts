/**
 * Machinima camera tracks: the saved JSON form, its defaults and validation.
 *
 * World space is the game's: metres, Z up. Times are seconds from the start of
 * the take (after the countdown). Vectors are plain arrays so tracks read and
 * write as JSON (from the panel, a file, or a devtools console).
 *
 * @file MachinimaTrack.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
import { isGraphicsName, type GraphicsOverrides } from "@engine/machinima/graphicsOverrides";

export type Vec3Tuple = [number, number, number];
export type QuatTuple = [number, number, number, number];

/**
 * How a segment moves from its key to the next one.
 * `hold` stays on this key until the next one, which makes a cut.
 */
export type EaseName = 'linear' | 'in' | 'out' | 'inOut' | 'smooth' | 'hold';
export const EASE_NAMES: readonly EaseName[] = ['linear', 'in', 'out', 'inOut', 'smooth', 'hold'];

/** Where a key looks: a fixed point, a fixed rotation, or an object found by tag (`pc` is the controlled character). */
export type CameraLook =
  | { point: Vec3Tuple }
  | { quat: QuatTuple }
  | { tag: string; offset?: Vec3Tuple };

export interface CameraKey {
  /** Seconds from the start of the take. */
  t: number;
  pos: Vec3Tuple;
  look: CameraLook;
  /** Vertical field of view in degrees. */
  fov?: number;
  /** Roll around the view direction, in degrees. */
  roll?: number;
  /** Easing from this key to the next. */
  ease?: EaseName;
}

interface CueBase { t: number }
/** Walk (or run) a creature to a point with the engine's pathfinding. */
export interface WalkToCue extends CueBase { type: 'walkTo'; tag: string; pos: Vec3Tuple; run?: boolean }
/** Place a creature at a point at once; `facing` is its yaw in radians (the engine's rotation.z). */
export interface MoveCue extends CueBase { type: 'move'; tag: string; pos: Vec3Tuple; facing?: number }
/** Play an ANIMATION_* constant (or an engine animation id ≥ 10000) on an object. */
export interface AnimCue extends CueBase { type: 'anim'; tag: string; anim: number; speed?: number; duration?: number }
/** Turn an object to a yaw (radians), or toward a point or another tag. */
export interface FaceCue extends CueBase { type: 'face'; tag: string; facing?: number; toward?: Vec3Tuple | string; instant?: boolean }
/** Set the world's speed (1 = normal, 0.25 = slow motion), ramped over `ramp` seconds. */
export interface TimeScaleCue extends CueBase { type: 'timeScale'; value: number; ramp?: number }
/** Fade the screen out to a colour (0-1 RGB) or back in. */
export interface FadeCue extends CueBase { type: 'fade'; dir: 'in' | 'out'; duration?: number; color?: Vec3Tuple }
/** Black bars to an aspect ratio (2.39 for scope), or null to remove them, over `duration` seconds. */
export interface LetterboxCue extends CueBase { type: 'letterbox'; aspect: number | null; duration?: number }
/** From now on, aim at a tag regardless of the keys (null hands aim back to the keys), blending over `blend` seconds. */
export interface LookAtTagCue extends CueBase { type: 'lookAtTag'; tag: string | null; offset?: Vec3Tuple; blend?: number }

export type MachinimaCue = WalkToCue | MoveCue | AnimCue | FaceCue | TimeScaleCue | FadeCue | LetterboxCue | LookAtTagCue;
export type MachinimaCueType = MachinimaCue['type'];
export const CUE_TYPES: readonly MachinimaCueType[] = ['walkTo', 'move', 'anim', 'face', 'timeScale', 'fade', 'letterbox', 'lookAtTag'];

/** Where the controlled character stands (and the chase camera looks) when a take starts. */
export interface MachinimaMark {
  pos: Vec3Tuple;
  /** Character yaw in radians. */
  facing: number;
  /** The chase camera's yaw, so controls line up the same way every take. */
  cameraFacing?: number;
}

export interface MachinimaOptions {
  /** Hide the HUD, cursor and floating text during takes. */
  hideHud: boolean;
  /** Seconds counted down before the take. */
  countdown: number;
  /** Frames per second for built-in recording. */
  fps: number;
  /** Seconds kept rolling after the last key. */
  tail: number;
}

export interface MachinimaTrack {
  version: 1;
  name: string;
  /** What the shot shows, for the preset list. */
  description?: string;
  /** Module the track is filmed in; `travel()` loads it before a take. */
  module?: string;
  /** Graphics settings switched on for the take and put back after (see graphicsOverrides.ts). */
  graphics?: GraphicsOverrides;
  /** Length of the take in seconds; defaults to the last key's time. */
  duration?: number;
  /** Path through the key positions. */
  interp?: 'catmullrom' | 'linear';
  near?: number;
  far?: number;
  mark?: MachinimaMark;
  cameraKeys: CameraKey[];
  cues?: MachinimaCue[];
  options?: Partial<MachinimaOptions>;
}

export const DEFAULT_FOV = 55;
export const DEFAULT_OPTIONS: MachinimaOptions = { hideHud: true, countdown: 5, fps: 60, tail: 0.5 };

export interface TrackValidation {
  /** The track with keys and cues sorted by time, present only when there are no errors. */
  track?: MachinimaTrack;
  errors: string[];
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isVec3 = (v: unknown): v is Vec3Tuple => Array.isArray(v) && v.length === 3 && v.every(isNum);
const isQuat = (v: unknown): v is QuatTuple => Array.isArray(v) && v.length === 4 && v.every(isNum);

function checkLook(look: unknown, where: string, errors: string[]): void {
  if (!look || typeof look !== 'object') { errors.push(`${where}.look must be {point}, {quat} or {tag}`); return; }
  const l = look as Record<string, unknown>;
  if ('point' in l) { if (!isVec3(l.point)) errors.push(`${where}.look.point must be [x, y, z]`); return; }
  if ('quat' in l) {
    if (!isQuat(l.quat)) errors.push(`${where}.look.quat must be [x, y, z, w]`);
    else if (Math.hypot(...(l.quat as number[])) < 1e-6) errors.push(`${where}.look.quat must not be zero`);
    return;
  }
  if ('tag' in l) {
    if (typeof l.tag !== 'string') errors.push(`${where}.look.tag must be a string`);
    if (l.offset !== undefined && !isVec3(l.offset)) errors.push(`${where}.look.offset must be [x, y, z]`);
    return;
  }
  errors.push(`${where}.look must be {point}, {quat} or {tag}`);
}

function checkCue(cue: unknown, where: string, errors: string[]): void {
  if (!cue || typeof cue !== 'object') { errors.push(`${where} must be an object`); return; }
  const c = cue as Record<string, unknown>;
  if (!isNum(c.t) || c.t < 0) errors.push(`${where}.t must be a time ≥ 0`);
  const needTag = (): void => { if (typeof c.tag !== 'string') errors.push(`${where}.tag must be a string`); };
  switch (c.type) {
    case 'walkTo':
      needTag();
      if (!isVec3(c.pos)) errors.push(`${where}.pos must be [x, y, z]`);
      break;
    case 'move':
      needTag();
      if (!isVec3(c.pos)) errors.push(`${where}.pos must be [x, y, z]`);
      if (c.facing !== undefined && !isNum(c.facing)) errors.push(`${where}.facing must be radians`);
      break;
    case 'anim':
      needTag();
      if (!isNum(c.anim)) errors.push(`${where}.anim must be an animation number`);
      break;
    case 'face':
      needTag();
      if (c.facing === undefined && c.toward === undefined) errors.push(`${where} needs facing or toward`);
      if (c.facing !== undefined && !isNum(c.facing)) errors.push(`${where}.facing must be radians`);
      if (c.toward !== undefined && !isVec3(c.toward) && typeof c.toward !== 'string') errors.push(`${where}.toward must be [x, y, z] or a tag`);
      break;
    case 'timeScale':
      if (!isNum(c.value) || c.value <= 0) errors.push(`${where}.value must be > 0`);
      break;
    case 'fade':
      if (c.dir !== 'in' && c.dir !== 'out') errors.push(`${where}.dir must be "in" or "out"`);
      if (c.color !== undefined && !isVec3(c.color)) errors.push(`${where}.color must be [r, g, b] from 0 to 1`);
      break;
    case 'letterbox':
      if (c.aspect !== null && (!isNum(c.aspect) || c.aspect <= 0)) errors.push(`${where}.aspect must be > 0 or null`);
      break;
    case 'lookAtTag':
      if (c.tag !== null && typeof c.tag !== 'string') errors.push(`${where}.tag must be a string or null`);
      if (c.offset !== undefined && !isVec3(c.offset)) errors.push(`${where}.offset must be [x, y, z]`);
      break;
    default:
      errors.push(`${where}.type must be one of ${CUE_TYPES.join(', ')}`);
  }
  for (const k of ['duration', 'ramp', 'blend', 'speed'] as const) {
    if (c[k] !== undefined && (!isNum(c[k]) || (c[k] as number) < 0)) errors.push(`${where}.${k} must be a number ≥ 0`);
  }
}

/** Check a track (e.g. parsed JSON) and return a sorted copy, or the list of problems. */
export function validateTrack(input: unknown): TrackValidation {
  const errors: string[] = [];
  if (!input || typeof input !== 'object') return { errors: ['track must be an object'] };
  const raw = input as Record<string, unknown>;
  if (raw.version !== undefined && raw.version !== 1) errors.push('version must be 1');
  if (typeof raw.name !== 'string' || !raw.name.trim()) errors.push('name must be a non-empty string');
  if (raw.interp !== undefined && raw.interp !== 'catmullrom' && raw.interp !== 'linear') errors.push('interp must be "catmullrom" or "linear"');
  if (raw.duration !== undefined && (!isNum(raw.duration) || raw.duration <= 0)) errors.push('duration must be > 0');
  for (const k of ['near', 'far'] as const) {
    if (raw[k] !== undefined && (!isNum(raw[k]) || (raw[k] as number) <= 0)) errors.push(`${k} must be > 0`);
  }

  const keys = raw.cameraKeys;
  if (!Array.isArray(keys) || keys.length === 0) {
    errors.push('cameraKeys must have at least one key');
  } else {
    keys.forEach((key, i) => {
      const where = `cameraKeys[${i}]`;
      if (!key || typeof key !== 'object') { errors.push(`${where} must be an object`); return; }
      const k = key as Record<string, unknown>;
      if (!isNum(k.t) || k.t < 0) errors.push(`${where}.t must be a time ≥ 0`);
      if (!isVec3(k.pos)) errors.push(`${where}.pos must be [x, y, z]`);
      checkLook(k.look, where, errors);
      if (k.fov !== undefined && (!isNum(k.fov) || k.fov <= 1 || k.fov >= 179)) errors.push(`${where}.fov must be between 1 and 179 degrees`);
      if (k.roll !== undefined && !isNum(k.roll)) errors.push(`${where}.roll must be degrees`);
      if (k.ease !== undefined && !EASE_NAMES.includes(k.ease as EaseName)) errors.push(`${where}.ease must be one of ${EASE_NAMES.join(', ')}`);
    });
  }

  if (raw.cues !== undefined) {
    if (!Array.isArray(raw.cues)) errors.push('cues must be an array');
    else raw.cues.forEach((cue, i) => checkCue(cue, `cues[${i}]`, errors));
  }

  if (raw.mark !== undefined) {
    const m = raw.mark as Record<string, unknown> | null;
    if (!m || !isVec3(m.pos) || !isNum(m.facing)) errors.push('mark must be {pos: [x, y, z], facing}');
    else if (m.cameraFacing !== undefined && !isNum(m.cameraFacing)) errors.push('mark.cameraFacing must be radians');
  }

  if (raw.options !== undefined) {
    const o = raw.options as Record<string, unknown> | null;
    if (!o || typeof o !== 'object') errors.push('options must be an object');
    else {
      if (o.hideHud !== undefined && typeof o.hideHud !== 'boolean') errors.push('options.hideHud must be true or false');
      if (o.countdown !== undefined && (!isNum(o.countdown) || o.countdown < 0)) errors.push('options.countdown must be ≥ 0');
      if (o.fps !== undefined && (!isNum(o.fps) || o.fps < 1 || o.fps > 240)) errors.push('options.fps must be from 1 to 240');
      if (o.tail !== undefined && (!isNum(o.tail) || o.tail < 0)) errors.push('options.tail must be ≥ 0');
    }
  }

  if (raw.description !== undefined && typeof raw.description !== 'string') errors.push('description must be a string');
  if (raw.module !== undefined && typeof raw.module !== 'string') errors.push('module must be a string');
  if (raw.graphics !== undefined) {
    const g = raw.graphics as Record<string, unknown> | null;
    if (!g || typeof g !== 'object' || Array.isArray(g)) errors.push('graphics must be an object');
    else for (const [name, value] of Object.entries(g)) {
      if (!isGraphicsName(name)) errors.push(`graphics.${name} is not a graphics setting`);
      else if (!isNum(value) || value < 0) errors.push(`graphics.${name} must be a number ≥ 0`);
    }
  }

  if (errors.length) return { errors };

  const clone = JSON.parse(JSON.stringify(raw)) as MachinimaTrack;
  clone.version = 1;
  clone.name = clone.name.trim();
  // Stable sorts keep equal-time keys in the order given (a cut is two keys at one time).
  clone.cameraKeys = clone.cameraKeys.map((k, i) => ({ k, i })).sort((a, b) => a.k.t - b.k.t || a.i - b.i).map((e) => e.k);
  if (clone.cues) clone.cues = clone.cues.map((c, i) => ({ c, i })).sort((a, b) => a.c.t - b.c.t || a.i - b.i).map((e) => e.c);
  return { track: clone, errors };
}

/** The take's length: the given duration, else the last key's time (at least a frame). */
export function trackDuration(track: MachinimaTrack): number {
  if (isNum(track.duration) && track.duration > 0) return track.duration;
  const last = track.cameraKeys[track.cameraKeys.length - 1]?.t ?? 0;
  const lastCue = track.cues?.length ? track.cues[track.cues.length - 1].t : 0;
  return Math.max(last, lastCue, 1 / 60);
}

export function trackOptions(track: MachinimaTrack): MachinimaOptions {
  return { ...DEFAULT_OPTIONS, ...(track.options ?? {}) };
}

/** An empty track to start from. */
export function newTrack(name = 'Untitled'): MachinimaTrack {
  return { version: 1, name, interp: 'catmullrom', cameraKeys: [], cues: [], options: { ...DEFAULT_OPTIONS } };
}
