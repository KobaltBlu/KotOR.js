import type { GraphicsOverrides } from "@engine/machinima/graphicsOverrides";
import { isGraphicsName } from "@engine/machinima/graphicsOverrides";
import { checkFilter, type PictureFilter } from "@engine/machinima/filters";
import { checkFocus, type CameraFocus } from "@engine/machinima/focus";
import { checkTransition, type ShotTransition } from "@engine/machinima/transitions";
import { CLIP_KIND } from "@engine/machinima/clips";
import { findActor, fitSequence, isActorRef, unknownActors } from "@engine/machinima/tracks";
import { checkMotion } from "@engine/machinima/titleMotion";
import { checkGameSound, checkSound } from "@engine/machinima/sounds";
import { checkEcho, type RoomEcho } from "@engine/machinima/roomEcho";
import { shotRanges } from "@engine/machinima/sequenceShots";

/**
 * A machinima sequence: a film as tracks, top to bottom, the way a video
 * editor has it. One track holds the camera's shots, end to end. Overlay
 * tracks hold what is laid over the picture, effects tracks what changes it,
 * sound tracks what is heard, and each actor has a track of what they do. Everything on a track is a clip
 * with a start and, for most, a length.
 *
 * A sequence is plain JSON, so it can be saved, exported and hand-edited.
 *
 * @file MachinimaSequence.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export type Vec3Tuple = [number, number, number];
export type QuatTuple = [number, number, number, number];

/**
 * How a segment moves from its key to the next one.
 * `hold` stays on this key until the next one, which makes a cut.
 */
export type EaseName = 'linear' | 'in' | 'out' | 'inOut' | 'smooth' | 'hold';
export const EASE_NAMES: readonly EaseName[] = ['linear', 'in', 'out', 'inOut', 'smooth', 'hold'];

/** An object found by tag (`pc` is the controlled character, `@name` a named actor track), and how far from it. */
export interface TagAim { tag: string; offset?: Vec3Tuple }
/** Where a key looks: a fixed point, a fixed rotation, or an object. */
export type CameraLook = { point: Vec3Tuple } | { quat: QuatTuple } | TagAim;

export interface CameraKey {
  id: string;
  /** Seconds from the start of its shot. Outside the shot's time it does not show, but still shapes the move. */
  t: number;
  pos: Vec3Tuple;
  look: CameraLook;
  /** Vertical field of view in degrees. */
  fov?: number;
  /** Roll around the view direction, in degrees. */
  roll?: number;
  /** Easing from this key to the next in its shot. */
  ease?: EaseName;
  /** What the camera focuses on here (null: everything is sharp). Left out, it is the shot's. */
  focus?: CameraFocus | null;
}

/** Shots play end to end, each for its own length. The camera holds still before its first key and after its last. */
export interface CameraShot {
  id: string;
  /** Seconds. */
  length: number;
  name?: string;
  /**
   * `game`: the game's own camera films it (the chase camera in play, a
   * cutscene's in one), for a shot that looks like playing. Its keys, if any, wait unused.
   */
  camera?: 'game';
  keys: CameraKey[];
  /** Aim at this the whole way, whatever the keys say. */
  aim?: TagAim;
  /** What the camera focuses on (null: everything is sharp). Left out, it is the sequence's. */
  focus?: CameraFocus | null;
  /** How the shot before gives way to this one. Left out, it is a cut. */
  transition?: ShotTransition;
}

/** Something with a focus of its own. */
export interface CameraFocusOwner { focus?: CameraFocus | null }

interface ClipBase {
  id: string;
  /** Seconds from the start of the sequence. */
  t: number;
}

/** A clip that shows from its start to its end, easing in and out. */
interface SpanClip extends ClipBase {
  length: number;
  /** Seconds it takes to come in and to go (default 0: at once). */
  fadeIn?: number;
  fadeOut?: number;
  /** Lasts the whole sequence, however long the shots make it; its start and length are kept in step. */
  whole?: true;
}

/** Where something sits in the picture. */
export type PicturePlace = 'topLeft' | 'top' | 'topRight' | 'left' | 'center' | 'right' | 'bottomLeft' | 'bottom' | 'bottomRight';
export const PICTURE_PLACES: readonly PicturePlace[] = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];

export type OverlayMoveType = 'slide' | 'rise' | 'zoom' | 'type' | 'wipe';
/** A way in or out for a title or image, for `length` seconds. `side` is where a slide or wipe comes from (default left) or goes to (default right). */
export interface OverlayMove { type: OverlayMoveType; length: number; side?: 'left' | 'right' }
/** A slow move for as long as it is up. `amount` is a part of its size for a zoom, and of the picture otherwise (default 0.06). */
export interface OverlayDrift { type: 'zoomIn' | 'zoomOut' | 'left' | 'right' | 'up' | 'down'; amount?: number }

/** An overlay with a place in the picture. */
interface PlacedClip extends SpanClip {
  /** Default: the centre. */
  place?: PicturePlace;
  /** Room kept to the edges it is placed at, as a part of the picture's height (default 0.05). */
  margin?: number;
  /** Moved from its place, as parts of the picture's width and height (right and down). */
  offset?: [number, number];
  opacity?: number;
  /** Placed in what the black bars leave of the picture, not on them. */
  insideBars?: true;
  /** How it comes and goes, along with its fades. Only a title can be typed. */
  moveIn?: OverlayMove;
  moveOut?: OverlayMove;
  drift?: OverlayDrift;
}

export type TitleFont = 'trajan' | 'oldRepublic' | 'clean';
export const TITLE_FONT_IDS: readonly TitleFont[] = ['trajan', 'oldRepublic', 'clean'];

/** Words on the picture. Long lines wrap. */
export interface TitleClip extends PlacedClip {
  type: 'title';
  text: string;
  /** Smaller words under it. */
  second?: string;
  /** Default: trajan. */
  font?: TitleFont;
  /** Height of the letters, as a part of the picture's height. */
  size: number;
  /** 0-1 RGB, default white. */
  color?: Vec3Tuple;
  align?: 'left' | 'center' | 'right';
  /** `false`: no soft shadow behind the letters. */
  shadow?: false;
}
/** A picture on the picture, such as a watermark: `logo`, or the name of one added to the studio. */
export interface ImageClip extends PlacedClip {
  type: 'image';
  image: string;
  /** Its width, as a part of the picture's width. */
  size: number;
}

/** Black bars around a wider (or narrower) shape, e.g. 2.39 for scope. */
export interface BarsClip extends SpanClip { type: 'bars'; aspect: number }
/** One colour over the whole picture (0-1 RGB, default black): with a fade, a fade to or from it. */
export interface SolidClip extends SpanClip { type: 'solid'; color?: Vec3Tuple; opacity?: number }
export type OverlayClip = BarsClip | SolidClip | TitleClip | ImageClip;

/** The picture's look while it lasts, over the sequence's own. */
export interface FilterClip extends SpanClip { type: 'filter'; filter: PictureFilter }
/** The world's speed while it lasts (1 = normal, 0.25 = slow motion). The camera and clips keep real time. */
export interface SpeedClip extends SpanClip { type: 'speed'; value: number }
export type EffectClip = FilterClip | SpeedClip;

/** A part of a sound clip's volume, `level` from 0 to 1, at a time in the sound's file. */
export interface VolumePoint { at: number; level: number }

/** A sound: the game's music, an effect or a voice line, or a file of your own. It keeps real time whatever the world's speed. */
export interface SoundClip extends SpanClip {
  type: 'sound';
  /** The name of one of the game's sounds, without an extension, or that of a file added to this browser, with it. */
  sound: string;
  /** 1 (the default) is as loud as the file, up to 2. */
  volume?: number;
  /** Seconds into the file it starts from. */
  from?: number;
  /** Starts over when the file ends. */
  loop?: true;
  /** How the volume changes along the way, in order. Past the end of the file they go with the times it starts over. */
  points?: VolumePoint[];
  /** Somebody speaks in it, so music can dip under it. The game's voice lines are known without this. */
  voice?: true;
}
/** How loud the game's own sound is while it lasts, from 0 (off) to 1. What is left out plays as it is. */
export interface GameSoundClip extends SpanClip { type: 'gameSound'; music?: number; ambience?: number; effects?: number; voices?: number }
/** Gives the game's sound another echo than the room's while it lasts. */
export interface RoomEchoClip extends SpanClip { type: 'roomEcho'; echo: RoomEcho }
export type SoundTrackClip = SoundClip | GameSoundClip | RoomEchoClip;

/** Walk (or run) to a point with the engine's pathfinding. */
export interface WalkToClip extends ClipBase { type: 'walkTo'; pos: Vec3Tuple; run?: boolean }
/** Be placed at a point at once; `facing` is a yaw in radians (the engine's rotation.z). */
export interface MoveClip extends ClipBase { type: 'move'; pos: Vec3Tuple; facing?: number }
/** Play an ANIMATION_* constant (or an engine animation id ≥ 10000), for `length` seconds or once through. */
export interface AnimClip extends ClipBase { type: 'anim'; anim: number; speed?: number; length?: number }
/** Turn to a yaw (radians), or toward a point or another tag. */
export interface FaceClip extends ClipBase { type: 'face'; facing?: number; toward?: Vec3Tuple | string; instant?: boolean }
/**
 * Draw weapons with their flourish (a lightsaber ignites), and keep them
 * drawn for `length` seconds after (default: the game's own short combat
 * stance before it powers down).
 */
export interface FlourishClip extends ClipBase { type: 'flourish'; length?: number }
/** Be the caller (OBJECT_SELF) of one of the game's scripts, e.g. the Endar Spire security computer's power conduit overload. */
export interface ScriptClip extends ClipBase { type: 'script'; script: string }
/**
 * Use a Force power (a spells.2da row) on a target tag or a point, without
 * needing to know it or spend Force points. `instant` skips the casting
 * animation's wind-up.
 */
export interface CastClip extends ClipBase { type: 'cast'; spell: number; target: string | Vec3Tuple; instant?: boolean }
/** Walk to a door and open it, or to a placeable and use it, as a click on it does. */
export interface UseClip extends ClipBase { type: 'use'; target: string }
/**
 * Use an item they carry (party members share the party's inventory) on a
 * target, as picking it from the action menu does: a grenade is thrown and
 * used up, a medpac applied. `item` is its tag or resref; with no target they
 * use it on themselves.
 */
export interface UseItemClip extends ClipBase { type: 'useItem'; item: string; target?: string }
/** Attack someone with what is in hand, as the player's attack order does; combat carries on from there. */
export interface AttackClip extends ClipBase { type: 'attack'; target: string }
/**
 * Start a conversation or cutscene: `dialog` (a .dlg resref, default their
 * own) spoken by the actor, to `listener` (default the player). A cutscene's
 * own camera and bars show in a `game` shot.
 */
export interface ConversationClip extends ClipBase { type: 'conversation'; dialog?: string; listener?: string }
export type ActorClip = WalkToClip | MoveClip | AnimClip | FlourishClip | FaceClip | ScriptClip | CastClip | AttackClip | UseClip | UseItemClip | ConversationClip;

export type Clip = OverlayClip | EffectClip | SoundTrackClip | ActorClip;
export type ClipType = Clip['type'];

interface TrackBase {
  id: string;
  name?: string;
  /** Previews and takes skip its clips. */
  muted?: boolean;
  /** The studio does not change what is on it. */
  locked?: boolean;
  /** `false`: its clips keep their times when shots change (a watermark). Otherwise they go along with the shot they are in. */
  follow?: false;
}
/** The shots. Every sequence has one, and it is never muted. */
export interface CameraTrack extends TrackBase { kind: 'camera'; shots: CameraShot[] }
/** Laid over the picture; the topmost overlay track is drawn last. */
export interface OverlayTrack extends TrackBase { kind: 'overlay'; clips: OverlayClip[] }
/** Changes the picture and the world's speed; the topmost effects track has the last word. */
export interface EffectsTrack extends TrackBase { kind: 'effects'; clips: EffectClip[] }
/** Sounds laid under the picture. They all play together, so the order only matters for the game's own sound. */
export interface SoundTrack extends TrackBase { kind: 'sound'; clips: SoundTrackClip[] }
/**
 * What one object does. With a name it is a part: anything can call it
 * `@name`, so giving the part to another object is one change.
 */
export interface ActorTrack extends TrackBase {
  kind: 'actor';
  /** Who plays it: `pc`, `party1`, or a tag (`SithPatrol#1` is the second that shares one). Looked up once, as a take starts. */
  tag: string;
  clips: ActorClip[];
}
export type ClipTrack = OverlayTrack | EffectsTrack | ActorTrack | SoundTrack;
export type SequenceTrack = CameraTrack | ClipTrack;
export type TrackKind = SequenceTrack['kind'];
export const TRACK_KINDS: readonly TrackKind[] = ['overlay', 'effects', 'camera', 'actor', 'sound'];

/** The same without its id, which it gets when it joins a sequence. */
export type New<T> = T extends unknown ? Omit<T, 'id'> & { id?: string } : never;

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
  /** Seconds kept rolling after the last shot. */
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
   * at any resolution, but the take runs slower than real time. Its sound is
   * a WAV beside the video. Built-in recording only.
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
  /** Leave filters out of takes, to add one later in an editor. Previews still show it. */
  recordClean: boolean;
}

/** Largest output side: WebGPU's guaranteed texture size. */
export const MAX_OUTPUT_SIDE = 8192;

export interface MachinimaSequence {
  version: 2;
  name: string;
  /** What it shows, for the preset list. */
  description?: string;
  /** Module it is filmed in; `travel()` loads it before a take. */
  module?: string;
  /** Graphics settings switched on for the take and put back after (see graphicsOverrides.ts). */
  graphics?: GraphicsOverrides;
  /**
   * The party's health when a take or preview starts: `full` (the default)
   * heals everyone, so no one limps through the shot on the injured
   * animations; `asIs` leaves it, for a shot meant to show wounds.
   */
  health?: 'full' | 'asIs';
  /** Previews and takes play only from `in` to `out`, in seconds. Either can be left out (see sequenceRange). */
  range?: { in?: number; out?: number };
  /** Path through the key positions. */
  interp?: 'catmullrom' | 'linear';
  near?: number;
  far?: number;
  mark?: MachinimaMark;
  /** The picture's look throughout; filter clips change it while they last. */
  filter?: PictureFilter;
  /** The camera's focus throughout (left out, everything is sharp); shots and keys can have their own. */
  focus?: CameraFocus;
  /** The echo of the game's sound throughout; left out, it is that of the room the character is in. Room echo clips change it while they last. */
  echo?: RoomEcho;
  /** Top to bottom, as the timeline shows them. */
  tracks: SequenceTrack[];
  options?: Partial<MachinimaOptions>;
}

export const DEFAULT_FOV = 55;
export const DEFAULT_OPTIONS: MachinimaOptions = { hideHud: true, countdown: 5, fps: 60, tail: 0.5, skipConversations: false, resolution: null, frameStep: false, speedBlur: false, cursor: false, recordClean: false };

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isVec3 = (v: unknown): v is Vec3Tuple => Array.isArray(v) && v.length === 3 && v.every(isNum);
const isQuat = (v: unknown): v is QuatTuple => Array.isArray(v) && v.length === 4 && v.every(isNum);

function checkAim(aim: unknown, where: string, errors: string[]): void {
  const a = aim as Record<string, unknown> | null;
  if (!a || typeof a !== 'object' || typeof a.tag !== 'string') { errors.push(`${where}.tag must be a string`); return; }
  if (a.offset !== undefined && !isVec3(a.offset)) errors.push(`${where}.offset must be [x, y, z]`);
}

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
    checkAim(l, `${where}.look`, errors);
    return;
  }
  errors.push(`${where}.look must be {point}, {quat} or {tag}`);
}


export interface SequenceValidation {
  /** The sequence, tidied (see fitSequence), present only when there are no errors. */
  sequence?: MachinimaSequence;
  errors: string[];
}

function checkPlaced(c: Record<string, unknown>, where: string, errors: string[]): void {
  checkMotion(c, where, errors);
  if (!isNum(c.size) || c.size <= 0 || c.size > 1) errors.push(`${where}.size must be above 0 and up to 1`);
  if (c.place !== undefined && !PICTURE_PLACES.includes(c.place as PicturePlace)) errors.push(`${where}.place must be one of ${PICTURE_PLACES.join(', ')}`);
  if (c.margin !== undefined && (!isNum(c.margin) || c.margin < 0 || c.margin > 0.5)) errors.push(`${where}.margin must be from 0 to 0.5`);
  if (c.offset !== undefined && !(Array.isArray(c.offset) && c.offset.length === 2 && c.offset.every(isNum))) errors.push(`${where}.offset must be [right, down]`);
  if (c.opacity !== undefined && (!isNum(c.opacity) || c.opacity < 0 || c.opacity > 1)) errors.push(`${where}.opacity must be from 0 to 1`);
  if (c.insideBars !== undefined && c.insideBars !== true) errors.push(`${where}.insideBars must be true or left out`);
}

function checkClip(clip: unknown, kind: TrackKind, where: string, errors: string[]): void {
  if (!clip || typeof clip !== 'object') { errors.push(`${where} must be an object`); return; }
  const c = clip as Record<string, unknown>;
  const types = (Object.keys(CLIP_KIND) as ClipType[]).filter((type) => CLIP_KIND[type] === kind);
  if (!types.includes(c.type as ClipType)) { errors.push(`${where}.type must be one of ${types.join(', ')}`); return; }
  if (!isNum(c.t) || c.t < 0) errors.push(`${where}.t must be a time ≥ 0`);
  if (kind !== 'actor') {
    if (!isNum(c.length) || c.length <= 0) errors.push(`${where}.length must be > 0`);
  } else if (c.length !== undefined && (!isNum(c.length) || c.length < 0)) errors.push(`${where}.length must be a number ≥ 0`);
  for (const k of ['fadeIn', 'fadeOut', 'speed'] as const) {
    if (c[k] !== undefined && (!isNum(c[k]) || (c[k] as number) < 0)) errors.push(`${where}.${k} must be a number ≥ 0`);
  }
  if (c.whole !== undefined && (c.whole !== true || kind === 'actor')) errors.push(`${where}.whole must be true or left out`);
  switch (c.type as ClipType) {
    case 'title':
      if (typeof c.text !== 'string' || (!c.text.trim() && !(typeof c.second === 'string' && c.second.trim()))) errors.push(`${where}.text must have some words`);
      if (c.second !== undefined && typeof c.second !== 'string') errors.push(`${where}.second must be words`);
      if (c.font !== undefined && !TITLE_FONT_IDS.includes(c.font as TitleFont)) errors.push(`${where}.font must be one of ${TITLE_FONT_IDS.join(', ')}`);
      if (c.color !== undefined && !isVec3(c.color)) errors.push(`${where}.color must be [r, g, b] from 0 to 1`);
      if (c.align !== undefined && !['left', 'center', 'right'].includes(c.align as string)) errors.push(`${where}.align must be left, center or right`);
      if (c.shadow !== undefined && c.shadow !== false) errors.push(`${where}.shadow must be false or left out`);
      checkPlaced(c, where, errors);
      break;
    case 'image':
      if (typeof c.image !== 'string' || !c.image.trim()) errors.push(`${where}.image must be the name of an image`);
      checkPlaced(c, where, errors);
      break;
    case 'bars':
      if (!isNum(c.aspect) || c.aspect <= 0) errors.push(`${where}.aspect must be > 0`);
      break;
    case 'solid':
      if (c.color !== undefined && !isVec3(c.color)) errors.push(`${where}.color must be [r, g, b] from 0 to 1`);
      if (c.opacity !== undefined && (!isNum(c.opacity) || c.opacity < 0 || c.opacity > 1)) errors.push(`${where}.opacity must be from 0 to 1`);
      break;
    case 'filter':
      checkFilter(c.filter, `${where}.filter`, errors);
      break;
    case 'sound':
      checkSound(c, where, errors);
      break;
    case 'gameSound':
      checkGameSound(c, where, errors);
      break;
    case 'roomEcho':
      checkEcho(c.echo, `${where}.echo`, errors);
      break;
    case 'speed':
      if (!isNum(c.value) || c.value <= 0) errors.push(`${where}.value must be > 0`);
      break;
    case 'move':
      if (c.facing !== undefined && !isNum(c.facing)) errors.push(`${where}.facing must be radians`);
      // falls through
    case 'walkTo':
      if (!isVec3(c.pos)) errors.push(`${where}.pos must be [x, y, z]`);
      break;
    case 'anim':
      if (!isNum(c.anim)) errors.push(`${where}.anim must be an animation number`);
      break;
    case 'face':
      if (c.facing === undefined && c.toward === undefined) errors.push(`${where} needs facing or toward`);
      if (c.facing !== undefined && !isNum(c.facing)) errors.push(`${where}.facing must be radians`);
      if (c.toward !== undefined && !isVec3(c.toward) && typeof c.toward !== 'string') errors.push(`${where}.toward must be [x, y, z] or a tag`);
      break;
    case 'script':
      if (typeof c.script !== 'string' || !c.script.trim()) errors.push(`${where}.script must be a script name`);
      break;
    case 'cast':
      if (!isNum(c.spell) || c.spell < 0 || !Number.isInteger(c.spell)) errors.push(`${where}.spell must be a spells.2da row`);
      if (!isVec3(c.target) && typeof c.target !== 'string') errors.push(`${where}.target must be a tag or [x, y, z]`);
      break;
    case 'attack':
    case 'use':
      if (typeof c.target !== 'string' || !c.target.trim()) errors.push(`${where}.target must be a tag`);
      break;
    case 'useItem':
      if (typeof c.item !== 'string' || !c.item.trim()) errors.push(`${where}.item must be an item's tag or resref`);
      if (c.target !== undefined && (typeof c.target !== 'string' || !c.target.trim())) errors.push(`${where}.target must be a tag`);
      break;
    case 'conversation':
      if (c.dialog !== undefined && (typeof c.dialog !== 'string' || !c.dialog.trim())) errors.push(`${where}.dialog must be a .dlg resref`);
      if (c.listener !== undefined && typeof c.listener !== 'string') errors.push(`${where}.listener must be a tag`);
      break;
  }
}

/** What is wrong with one clip (empty when it can play), worded for the clip's own form. */
export function clipProblems(clip: Clip, sequence?: Pick<MachinimaSequence, 'tracks'> | null): string[] {
  const errors: string[] = [];
  checkClip(clip, CLIP_KIND[clip.type], 'clip', errors);
  if (sequence) for (const name of unknownActors(clip, sequence)) errors.push(`${name} is not the name of an actor track`);
  return errors.map((e) => e.replace(/^clip\.?/, '').trim());
}

function checkShot(shot: unknown, where: string, errors: string[]): void {
  const s = shot as Record<string, unknown> | null;
  if (!s || typeof s !== 'object') { errors.push(`${where} must be an object`); return; }
  if (!isNum(s.length) || s.length <= 0) errors.push(`${where}.length must be > 0`);
  if (s.name !== undefined && typeof s.name !== 'string') errors.push(`${where}.name must be a string`);
  if (s.camera !== undefined && s.camera !== 'game') errors.push(`${where}.camera must be "game" or left out`);
  if (s.aim !== undefined) checkAim(s.aim, `${where}.aim`, errors);
  if (s.focus !== undefined && s.focus !== null) checkFocus(s.focus, `${where}.focus`, errors);
  if (s.transition !== undefined) checkTransition(s.transition, `${where}.transition`, errors);
  const keys = s.keys ?? (s.camera === 'game' ? [] : undefined);
  if (!Array.isArray(keys) || (!keys.length && s.camera !== 'game')) { errors.push(`${where}.keys must have at least one key`); return; }
  keys.forEach((key, i) => {
    const at = `${where}.keys[${i}]`;
    if (!key || typeof key !== 'object') { errors.push(`${at} must be an object`); return; }
    const k = key as Record<string, unknown>;
    // One trimmed off the start of its shot is before it.
    if (!isNum(k.t)) errors.push(`${at}.t must be seconds from the start of the shot`);
    if (!isVec3(k.pos)) errors.push(`${at}.pos must be [x, y, z]`);
    checkLook(k.look, at, errors);
    if (k.fov !== undefined && (!isNum(k.fov) || k.fov <= 1 || k.fov >= 179)) errors.push(`${at}.fov must be between 1 and 179 degrees`);
    if (k.roll !== undefined && !isNum(k.roll)) errors.push(`${at}.roll must be degrees`);
    if (k.ease !== undefined && !EASE_NAMES.includes(k.ease as EaseName)) errors.push(`${at}.ease must be one of ${EASE_NAMES.join(', ')}`);
    if (k.focus !== undefined && k.focus !== null) checkFocus(k.focus, `${at}.focus`, errors);
  });
}

function checkTracks(tracks: unknown, errors: string[]): void {
  if (!Array.isArray(tracks)) { errors.push('tracks must be an array'); return; }
  const names = new Set<string>();
  tracks.forEach((track, i) => {
    const where = `tracks[${i}]`;
    const t = track as Record<string, unknown> | null;
    if (!t || !TRACK_KINDS.includes(t.kind as TrackKind)) { errors.push(`${where}.kind must be one of ${TRACK_KINDS.join(', ')}`); return; }
    if (t.name !== undefined && (typeof t.name !== 'string' || !t.name.trim() || t.name.trim().startsWith('@'))) errors.push(`${where}.name must be a name without the @`);
    for (const k of ['muted', 'locked'] as const) if (t[k] !== undefined && typeof t[k] !== 'boolean') errors.push(`${where}.${k} must be true or false`);
    if (t.follow !== undefined && t.follow !== false) errors.push(`${where}.follow must be false or left out`);
    if (t.kind === 'camera') {
      if (!Array.isArray(t.shots)) errors.push(`${where}.shots must be an array`);
      else t.shots.forEach((shot, n) => checkShot(shot, `${where}.shots[${n}]`, errors));
      return;
    }
    if (!Array.isArray(t.clips)) errors.push(`${where}.clips must be an array`);
    else t.clips.forEach((clip, n) => checkClip(clip, t.kind as TrackKind, `${where}.clips[${n}]`, errors));
    if (t.kind !== 'actor') return;
    if (typeof t.tag !== 'string' || !t.tag.trim() || isActorRef(t.tag)) errors.push(`${where}.tag must be an object's tag`);
    if (typeof t.name !== 'string') return;
    const key = t.name.trim().toLowerCase();
    if (names.has(key)) errors.push(`${where}.name "${t.name.trim()}" is used twice`);
    names.add(key);
  });
  if (tracks.filter((t) => t?.kind === 'camera').length > 1) errors.push('there can only be one camera track');
}

/** Every `@name` used has an actor track (once the shapes are known to be good). */
function checkNames(sequence: MachinimaSequence, errors: string[]): void {
  const check = (tag: string | undefined, where: string) => {
    if (isActorRef(tag) && !findActor(sequence, tag)) errors.push(`${where} uses ${tag}, which no actor track is named`);
  };
  check(sequence.focus?.tag, 'focus');
  sequence.tracks.forEach((track, i) => {
    if (track.kind === 'camera') {
      track.shots.forEach((shot, n) => {
        const where = `tracks[${i}].shots[${n}]`;
        check(shot.aim?.tag, `${where}.aim`);
        check(shot.focus?.tag, `${where}.focus`);
        (shot.keys ?? []).forEach((key, k) => {
          check((key.look as Partial<TagAim>).tag, `${where}.keys[${k}].look`);
          check(key.focus?.tag, `${where}.keys[${k}].focus`);
        });
      });
    } else {
      track.clips.forEach((clip, n) => { for (const name of unknownActors(clip, sequence)) check(name, `tracks[${i}].clips[${n}]`); });
    }
  });
}

/** Check a sequence (e.g. parsed JSON) and return a tidied copy, or the list of problems. */
export function validateSequence(input: unknown): SequenceValidation {
  const errors: string[] = [];
  if (!input || typeof input !== 'object') return { errors: ['a sequence must be an object'] };
  const raw = input as Record<string, unknown>;
  if (raw.version !== undefined && raw.version !== 2) errors.push('version must be 2');
  if (typeof raw.name !== 'string' || !raw.name.trim()) errors.push('name must be a non-empty string');
  if (raw.interp !== undefined && raw.interp !== 'catmullrom' && raw.interp !== 'linear') errors.push('interp must be "catmullrom" or "linear"');
  if (raw.range !== undefined) {
    const r = raw.range as Record<string, unknown> | null;
    if (!r || typeof r !== 'object' || (['in', 'out'] as const).some((k) => r[k] !== undefined && (!isNum(r[k]) || (r[k] as number) < 0))) errors.push('range must be {in, out}, each a time \u2265 0');
  }
  for (const k of ['near', 'far'] as const) {
    if (raw[k] !== undefined && (!isNum(raw[k]) || (raw[k] as number) <= 0)) errors.push(`${k} must be > 0`);
  }
  if (raw.health !== undefined && raw.health !== 'full' && raw.health !== 'asIs') errors.push('health must be "full" or "asIs"');
  if (raw.filter !== undefined) checkFilter(raw.filter, 'filter', errors);
  if (raw.focus !== undefined) checkFocus(raw.focus, 'focus', errors);
  if (raw.echo !== undefined) checkEcho(raw.echo, 'echo', errors);
  checkTracks(raw.tracks, errors);
  if (!errors.length) checkNames(raw as unknown as MachinimaSequence, errors);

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

  const sequence = JSON.parse(JSON.stringify(raw)) as MachinimaSequence;
  sequence.version = 2;
  sequence.name = sequence.name.trim();
  fitSequence(sequence);
  return { sequence, errors };
}

/** How long it lasts: to the end of the last shot, or with no shots to the end of the last clip. */
export function sequenceDuration(sequence: MachinimaSequence): number {
  const shots = shotRanges(sequence);
  if (shots.length) return shots[shots.length - 1].end;
  let end = 0;
  for (const track of sequence.tracks) {
    if (track.kind !== 'camera') for (const clip of track.clips) if (!('whole' in clip)) end = Math.max(end, clip.t + ('length' in clip ? clip.length ?? 0 : 0));
  }
  return end;
}

export function sequenceOptions(sequence: MachinimaSequence): MachinimaOptions {
  return { ...DEFAULT_OPTIONS, ...(sequence.options ?? {}) };
}

/** An empty sequence to start from: a camera track and one for the controlled character. */
export function newSequence(name = 'Untitled'): MachinimaSequence {
  const sequence: MachinimaSequence = {
    version: 2, name, interp: 'catmullrom', options: { ...DEFAULT_OPTIONS },
    tracks: [{ id: '', kind: 'camera', shots: [] }, { id: '', kind: 'actor', tag: 'pc', clips: [] }],
  };
  fitSequence(sequence);
  return sequence;
}
