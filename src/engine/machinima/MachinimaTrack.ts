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
import { checkFilter, type PictureFilter } from "@engine/machinima/filters";
import { checkFocus, type CameraFocus } from "@engine/machinima/focus";
import { findActor, isActorRef, unknownActors } from "@engine/machinima/trackActors";
import { fitShots, shotRanges } from "@engine/machinima/trackShots";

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
  /** Easing from this key to the next in its shot. */
  ease?: EaseName;
  /** The shot it is in, as an index into the track's shots. Left out, it goes in the one at its time. */
  shot?: number;
}

/** One shot of a camera track (see trackShots). Shots play end to end, in this order. */
export interface TrackShot {
  /** Seconds. The camera holds still before its first key and after its last. */
  length: number;
  name?: string;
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
/**
 * Draw the creature's weapons with their flourish (a lightsaber ignites), and
 * keep them drawn for `hold` seconds after (default: the game's own short
 * combat stance before it powers down).
 */
export interface FlourishCue extends CueBase { type: 'flourish'; tag: string; hold?: number }
/** Set the world's speed (1 = normal, 0.25 = slow motion), ramped over `ramp` seconds. */
export interface TimeScaleCue extends CueBase { type: 'timeScale'; value: number; ramp?: number }
/** Fade the screen out to a colour (0-1 RGB) or back in. */
export interface FadeCue extends CueBase { type: 'fade'; dir: 'in' | 'out'; duration?: number; color?: Vec3Tuple }
/** Eases to a filter over `duration` seconds (default 1); null goes back to the track's own. */
export interface FilterCue extends CueBase { type: 'filter'; filter: PictureFilter | null; duration?: number }
/** Pulls the camera's focus to something else over `duration` seconds (default 1); null goes back to the track's own. */
export interface FocusCue extends CueBase { type: 'focus'; focus: CameraFocus | null; duration?: number }
/** Black bars to an aspect ratio (2.39 for scope), or null to remove them, over `duration` seconds. */
export interface LetterboxCue extends CueBase { type: 'letterbox'; aspect: number | null; duration?: number }
/** From now on, aim at a tag regardless of the keys (null hands aim back to the keys), blending over `blend` seconds. */
export interface LookAtTagCue extends CueBase { type: 'lookAtTag'; tag: string | null; offset?: Vec3Tuple; blend?: number }
/**
 * Run one of the game's scripts with an object as its caller (OBJECT_SELF),
 * e.g. the Endar Spire security computer's power conduit overload.
 */
export interface ScriptCue extends CueBase { type: 'script'; tag: string; script: string }
/**
 * A creature uses a Force power (a spells.2da row) on a target tag or a point,
 * without needing to know it or spend Force points. `instant` skips the
 * casting animation's wind-up.
 */
export interface CastCue extends CueBase { type: 'cast'; tag: string; spell: number; target: string | Vec3Tuple; instant?: boolean }

/** A creature walks to a door and opens it, or to a placeable and uses it, as a click on it does. */
export interface UseCue extends CueBase { type: 'use'; tag: string; target: string }
/** A creature attacks another with what it holds, as the player's attack order does; combat carries on from there. */
export interface AttackCue extends CueBase { type: 'attack'; tag: string; target: string }
/**
 * Start a conversation or cutscene: `dialog` (a .dlg resref, default the
 * owner's own conversation) spoken by the object `tag`, to `listener` (default
 * the player). A cutscene's own camera and letterbox play with a `camera: 'game'` track.
 */
export interface ConversationCue extends CueBase { type: 'conversation'; tag: string; dialog?: string; listener?: string }

export type MachinimaCue = WalkToCue | MoveCue | AnimCue | FlourishCue | FaceCue | TimeScaleCue | FadeCue | LetterboxCue | FilterCue | FocusCue | LookAtTagCue | ScriptCue | CastCue | AttackCue | UseCue | ConversationCue;
export type MachinimaCueType = MachinimaCue['type'];
export const CUE_TYPES: readonly MachinimaCueType[] = ['walkTo', 'move', 'anim', 'flourish', 'face', 'timeScale', 'fade', 'letterbox', 'filter', 'focus', 'lookAtTag', 'script', 'cast', 'attack', 'use', 'conversation'];

/** Where the controlled character stands (and the chase camera looks) when a take starts. */
export interface MachinimaMark {
  pos: Vec3Tuple;
  /** Character yaw in radians. */
  facing: number;
  /** The chase camera's yaw, so controls line up the same way every take. */
  cameraFacing?: number;
  /**
   * What the character holds for the take, by item template (e.g.
   * `g_w_lghtsbr01`, a blue lightsaber); null empties the hand. Put in hand
   * when the character goes to the mark; hands left out keep what they hold.
   */
  equip?: MarkEquipment;
}

export interface MarkEquipment {
  rightHand?: string | null;
  leftHand?: string | null;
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
  /**
   * Close conversations that a take sets off (a companion who speaks up once
   * the enemies in a room are dead), so the shot's camera keeps running.
   */
  skipConversations: boolean;
  /**
   * Size the game renders at for previews and takes, `[width, height]` in
   * pixels (e.g. `[3840, 2160]`), fitted into the window with black bars;
   * null renders at the window's own size.
   */
  resolution: [number, number] | null;
  /**
   * Record frame by frame: the game steps exactly 1/fps per frame and every
   * frame is encoded, however long it takes to draw. The video plays smoothly
   * at any resolution, but the take runs slower than real time and has no
   * audio. Built-in recording only.
   */
  frameStep: boolean;
  /**
   * Draw the Force Speed / swoop speed blur during takes. Off by default: the
   * accumulation smears every frame of a recording.
   */
  speedBlur: boolean;
  /**
   * Draw the mouse cursor during takes. Off by default: it reads as a stray
   * arrow. Hidden, it still moves, picks and turns the camera at the screen's
   * left and right edges, so leave it mid-screen.
   */
  cursor: boolean;
  /** Leave the filter out of takes, to add one later in an editor. Previews still show it. */
  recordClean: boolean;
}

/** A member of the track's cast. Cues, targets and camera aims write it as `@name`. */
export interface MachinimaActor {
  name: string;
  /** The object that plays the part: a tag as cues use it (`pc`, `party1`, `SithPatrol#1`). It is looked up once, as a take starts. */
  tag: string;
}

/** What the user changed on a timeline lane. The list's order is the lanes' order. */
export interface LaneSettings {
  /** The lane's id (see cueLanes). */
  id: string;
  /** Takes and previews skip the lane's cues. */
  muted?: boolean;
  /** The studio does not change the lane's cues. */
  locked?: boolean;
}

/** Largest output side: WebGPU's guaranteed texture size. */
export const MAX_OUTPUT_SIDE = 8192;

export interface MachinimaTrack {
  version: 1;
  name: string;
  /** What the shot shows, for the preset list. */
  description?: string;
  /** Module the track is filmed in; `travel()` loads it before a take. */
  module?: string;
  /** Graphics settings switched on for the take and put back after (see graphicsOverrides.ts). */
  graphics?: GraphicsOverrides;
  /**
   * The party's health when a take or preview starts: `full` (the default)
   * heals everyone, so no one limps through the shot on the injured
   * animations; `asIs` leaves it, for a shot meant to show wounds.
   */
  health?: 'full' | 'asIs';
  /**
   * Whose camera films the take: the track's keys (the default), or the
   * game's own (the chase camera in play, a cutscene's camera in one), for
   * shots that look like playing, HUD and all. A `game` track needs no keys
   * but needs a duration.
   */
  camera?: 'track' | 'game';
  /** Length of the take in seconds, for one filmed by the game's camera. A track with keys is as long as its shots. */
  duration?: number;
  /** Previews and takes play only from `in` to `out`, in seconds. Either can be left out (see trackRange). */
  range?: { in?: number; out?: number };
  /** Path through the key positions. */
  interp?: 'catmullrom' | 'linear';
  near?: number;
  far?: number;
  mark?: MachinimaMark;
  /** Left out, they are worked out from the keys: a cut is two keys at one time. */
  shots?: TrackShot[];
  cameraKeys: CameraKey[];
  cues?: MachinimaCue[];
  /** Names for the objects the cues use, so a part can go to another object in one change. */
  actors?: MachinimaActor[];
  lanes?: LaneSettings[];
  /** The picture's filter for the whole take; filter cues change it on the way. */
  filter?: PictureFilter;
  /** The camera's focus for the whole take (left out, everything is sharp); focus cues change it on the way. */
  focus?: CameraFocus;
  options?: Partial<MachinimaOptions>;
}

export const DEFAULT_FOV = 55;
export const DEFAULT_OPTIONS: MachinimaOptions = { hideHud: true, countdown: 5, fps: 60, tail: 0.5, skipConversations: false, resolution: null, frameStep: false, speedBlur: false, cursor: false, recordClean: false };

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
    case 'flourish':
      needTag();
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
    case 'filter':
      if (c.filter !== null) checkFilter(c.filter, `${where}.filter`, errors);
      break;
    case 'focus':
      if (c.focus !== null) checkFocus(c.focus, `${where}.focus`, errors);
      break;
    case 'lookAtTag':
      if (c.tag !== null && typeof c.tag !== 'string') errors.push(`${where}.tag must be a string or null`);
      if (c.offset !== undefined && !isVec3(c.offset)) errors.push(`${where}.offset must be [x, y, z]`);
      break;
    case 'script':
      needTag();
      if (typeof c.script !== 'string' || !c.script.trim()) errors.push(`${where}.script must be a script name`);
      break;
    case 'cast':
      needTag();
      if (!isNum(c.spell) || c.spell < 0 || !Number.isInteger(c.spell)) errors.push(`${where}.spell must be a spells.2da row`);
      if (!isVec3(c.target) && typeof c.target !== 'string') errors.push(`${where}.target must be a tag or [x, y, z]`);
      break;
    case 'attack':
    case 'use':
      needTag();
      if (typeof c.target !== 'string' || !c.target.trim()) errors.push(`${where}.target must be a tag`);
      break;
    case 'conversation':
      needTag();
      if (c.dialog !== undefined && (typeof c.dialog !== 'string' || !c.dialog.trim())) errors.push(`${where}.dialog must be a .dlg resref`);
      if (c.listener !== undefined && typeof c.listener !== 'string') errors.push(`${where}.listener must be a tag`);
      break;
    default:
      errors.push(`${where}.type must be one of ${CUE_TYPES.join(', ')}`);
  }
  for (const k of ['duration', 'ramp', 'blend', 'speed', 'hold'] as const) {
    if (c[k] !== undefined && (!isNum(c[k]) || (c[k] as number) < 0)) errors.push(`${where}.${k} must be a number ≥ 0`);
  }
}

/** What is wrong with one cue (empty when it can play), worded for the cue's own form. */
export function cueProblems(cue: unknown, track?: Pick<MachinimaTrack, 'actors'> | null): string[] {
  const errors: string[] = [];
  checkCue(cue, 'cue', errors);
  if (track && cue && typeof cue === 'object') {
    for (const name of unknownActors(cue as MachinimaCue, track)) errors.push(`${name} is not in the cast`);
  }
  return errors.map((e) => e.replace(/^cue\.?/, '').trim());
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
  if (raw.range !== undefined) {
    const r = raw.range as Record<string, unknown> | null;
    if (!r || typeof r !== 'object' || (['in', 'out'] as const).some((k) => r[k] !== undefined && (!isNum(r[k]) || (r[k] as number) < 0))) errors.push('range must be {in, out}, each a time \u2265 0');
  }
  for (const k of ['near', 'far'] as const) {
    if (raw[k] !== undefined && (!isNum(raw[k]) || (raw[k] as number) <= 0)) errors.push(`${k} must be > 0`);
  }

  if (raw.camera !== undefined && raw.camera !== 'track' && raw.camera !== 'game') errors.push('camera must be "track" or "game"');
  if (raw.health !== undefined && raw.health !== 'full' && raw.health !== 'asIs') errors.push('health must be "full" or "asIs"');
  const gameCamera = raw.camera === 'game';
  if (gameCamera && raw.duration === undefined) errors.push('a camera: "game" track needs a duration');
  const shots = Array.isArray(raw.shots) && raw.shots.length ? raw.shots : null;
  if (raw.shots !== undefined && !Array.isArray(raw.shots)) errors.push('shots must be an array');
  shots?.forEach((shot, i) => {
    const s = shot as Record<string, unknown> | null;
    if (!s || !isNum(s.length) || s.length <= 0) errors.push(`shots[${i}].length must be > 0`);
    if (s && s.name !== undefined && typeof s.name !== 'string') errors.push(`shots[${i}].name must be a string`);
  });
  const keys = raw.cameraKeys ?? (gameCamera ? [] : undefined);
  if (!Array.isArray(keys) || (keys.length === 0 && !gameCamera)) {
    errors.push('cameraKeys must have at least one key');
  } else {
    keys.forEach((key, i) => {
      const where = `cameraKeys[${i}]`;
      if (!key || typeof key !== 'object') { errors.push(`${where} must be an object`); return; }
      const k = key as Record<string, unknown>;
      const inShot = !!shots && k.shot !== undefined;
      if (inShot && !shots[k.shot as number]) errors.push(`${where}.shot must be the number of a shot, from 0`);
      // A key trimmed off the start of its shot can be before the take.
      if (!isNum(k.t) || (k.t < 0 && !inShot)) errors.push(`${where}.t must be a time ≥ 0`);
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

  if (raw.filter !== undefined) checkFilter(raw.filter, 'filter', errors);
  if (raw.focus !== undefined) checkFocus(raw.focus, 'focus', errors);
  if (raw.actors !== undefined) {
    if (!Array.isArray(raw.actors)) errors.push('actors must be an array');
    else {
      const seen = new Set<string>();
      raw.actors.forEach((actor, i) => {
        const a = actor as Record<string, unknown> | null;
        const where = `actors[${i}]`;
        if (!a || typeof a.name !== 'string' || !a.name.trim() || a.name.trim().startsWith('@')) { errors.push(`${where}.name must be a name without the @`); return; }
        if (typeof a.tag !== 'string' || !a.tag.trim() || isActorRef(a.tag)) errors.push(`${where}.tag must be an object's tag`);
        const key = a.name.trim().toLowerCase();
        if (seen.has(key)) errors.push(`${where}.name "${a.name.trim()}" is used twice`);
        seen.add(key);
      });
    }
  }
  if (raw.lanes !== undefined && (!Array.isArray(raw.lanes) || raw.lanes.some((l) => !l || typeof l.id !== 'string'
    || (l.muted !== undefined && typeof l.muted !== 'boolean') || (l.locked !== undefined && typeof l.locked !== 'boolean')))) {
    errors.push('lanes must be a list of {id, muted, locked}');
  }
  if (!errors.length) {
    // Shapes are good, so the names can be looked up.
    const cast = raw as unknown as MachinimaTrack;
    (cast.cues ?? []).forEach((cue, i) => { for (const name of unknownActors(cue, cast)) errors.push(`cues[${i}] uses ${name}, which is not in actors`); });
    if (isActorRef(cast.focus?.tag) && !findActor(cast, cast.focus?.tag)) errors.push(`focus uses ${cast.focus?.tag}, which is not in actors`);
    (cast.cameraKeys ?? []).forEach((key, i) => {
      const tag = (key.look as { tag?: string }).tag;
      if (isActorRef(tag) && !findActor(cast, tag)) errors.push(`cameraKeys[${i}] looks at ${tag}, which is not in actors`);
    });
  }

  if (raw.mark !== undefined) {
    const m = raw.mark as Record<string, unknown> | null;
    if (!m || !isVec3(m.pos) || !isNum(m.facing)) errors.push('mark must be {pos: [x, y, z], facing}');
    else if (m.cameraFacing !== undefined && !isNum(m.cameraFacing)) errors.push('mark.cameraFacing must be radians');
    if (m && m.equip !== undefined) {
      const e = m.equip as Record<string, unknown> | null;
      if (!e || typeof e !== 'object' || Array.isArray(e)) errors.push('mark.equip must be {rightHand, leftHand}');
      else for (const [hand, item] of Object.entries(e)) {
        if (hand !== 'rightHand' && hand !== 'leftHand') errors.push(`mark.equip.${hand} is not a hand (rightHand or leftHand)`);
        else if (item !== null && (typeof item !== 'string' || !item.trim())) errors.push(`mark.equip.${hand} must be an item template or null`);
      }
    }
  }

  if (raw.options !== undefined) {
    const o = raw.options as Record<string, unknown> | null;
    if (!o || typeof o !== 'object') errors.push('options must be an object');
    else {
      if (o.hideHud !== undefined && typeof o.hideHud !== 'boolean') errors.push('options.hideHud must be true or false');
      if (o.countdown !== undefined && (!isNum(o.countdown) || o.countdown < 0)) errors.push('options.countdown must be ≥ 0');
      if (o.fps !== undefined && (!isNum(o.fps) || o.fps < 1 || o.fps > 240)) errors.push('options.fps must be from 1 to 240');
      if (o.tail !== undefined && (!isNum(o.tail) || o.tail < 0)) errors.push('options.tail must be ≥ 0');
      if (o.skipConversations !== undefined && typeof o.skipConversations !== 'boolean') errors.push('options.skipConversations must be true or false');
      if (o.frameStep !== undefined && typeof o.frameStep !== 'boolean') errors.push('options.frameStep must be true or false');
      if (o.speedBlur !== undefined && typeof o.speedBlur !== 'boolean') errors.push('options.speedBlur must be true or false');
      if (o.cursor !== undefined && typeof o.cursor !== 'boolean') errors.push('options.cursor must be true or false');
      if (o.recordClean !== undefined && typeof o.recordClean !== 'boolean') errors.push('options.recordClean must be true or false');
      if (o.resolution !== undefined && o.resolution !== null) {
        const r = o.resolution;
        const side = (v: unknown) => Number.isInteger(v) && (v as number) >= 16 && (v as number) <= MAX_OUTPUT_SIDE;
        if (!Array.isArray(r) || r.length !== 2 || !side(r[0]) || !side(r[1])) errors.push(`options.resolution must be [width, height] in whole pixels from 16 to ${MAX_OUTPUT_SIDE}, or null`);
      }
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
  clone.cameraKeys ??= [];
  clone.name = clone.name.trim();
  // Stable sorts keep equal-time keys in the order given (a cut is two keys at one time).
  clone.cameraKeys = clone.cameraKeys.map((k, i) => ({ k, i })).sort((a, b) => a.k.t - b.k.t || a.i - b.i).map((e) => e.k);
  if (clone.cues) clone.cues = clone.cues.map((c, i) => ({ c, i })).sort((a, b) => a.c.t - b.c.t || a.i - b.i).map((e) => e.c);
  fitShots(clone);
  return { track: clone, errors };
}

/** The take's length: the end of the last shot, or as given for one without shots (else to its last cue). */
export function trackDuration(track: MachinimaTrack): number {
  if (isNum(track.duration) && track.duration > 0) return track.duration;
  if (track.shots?.length) return Math.max(shotRanges(track)[track.shots.length - 1]?.end ?? 0, 1 / 60);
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
