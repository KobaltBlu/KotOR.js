import type {
  Clip, ClipTrack, ClipType, EffectClip, New, OverlayClip, SolidClip, SoundTrackClip, Vec3Tuple,
} from "@engine/machinima/MachinimaSequence";
import { filterName } from "@engine/machinima/filters";
import { effectName } from "@engine/machinima/gameEffects";
import { gameSoundSummary } from "@engine/machinima/sounds";
import { echoSummary } from "@engine/machinima/roomEcho";
import { echoName } from "@engine/machinima/gameEchoes";

/**
 * The clips on a sequence's tracks: which kind of track each type goes on, a
 * name and a line of help for each, a new one of each type, and how long they
 * last. Overlays, effects and sounds last from their start to their end. What an actor
 * does starts at a time and takes as long as it takes, unless it has a length.
 *
 * @file clips.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export const CLIP_KIND: Record<ClipType, ClipTrack['kind']> = {
  title: 'overlay', image: 'overlay', bars: 'overlay', solid: 'overlay',
  filter: 'effects', speed: 'effects',
  sound: 'sound', gameSound: 'sound', roomEcho: 'sound',
  walkTo: 'actor', move: 'actor', anim: 'actor', face: 'actor', flourish: 'actor', attack: 'actor', cast: 'actor', use: 'actor', useItem: 'actor',
  conversation: 'actor', script: 'actor',
};

/** The clip types that go on a kind of track. */
export function clipTypesOn(kind: string): ClipType[] {
  return (Object.keys(CLIP_KIND) as ClipType[]).filter((type) => CLIP_KIND[type] === kind);
}

export const CLIP_INFO: Record<ClipType, { label: string; hint: string }> = {
  title: { label: 'Title', hint: 'Words on the picture' },
  image: { label: 'Image', hint: 'A logo or another picture on the picture' },
  bars: { label: 'Bars', hint: 'Black bars around a wider shape' },
  solid: { label: 'Colour', hint: 'One colour over the picture; with a fade, a fade to or from it' },
  filter: { label: 'Filter', hint: 'Change how the picture looks while it lasts' },
  speed: { label: 'Speed', hint: 'Slow the world down or speed it up while it lasts' },
  sound: { label: 'Sound', hint: 'Music, an effect or a voice line of the game, or a sound file of yours' },
  gameSound: { label: 'Game sound', hint: 'Turn the game\u2019s own music, ambience, effects or voices down while it lasts' },
  roomEcho: { label: 'Room echo', hint: 'Give the game\u2019s sound the echo of another room while it lasts' },
  walkTo: { label: 'Walk to', hint: 'Walk or run to a point, finding the way' },
  move: { label: 'Move', hint: 'Be put on a point at once, optionally turned' },
  anim: { label: 'Animation', hint: 'Play an animation (a gesture, a pose, a loop)' },
  face: { label: 'Face', hint: 'Turn to an angle, a point or someone' },
  flourish: { label: 'Flourish', hint: 'Draw weapons with their flourish (a lightsaber ignites)' },
  attack: { label: 'Attack', hint: 'Attack someone' },
  cast: { label: 'Cast', hint: 'Use a Force power on someone or a point' },
  use: { label: 'Use', hint: 'Open a door or use a placeable' },
  useItem: { label: 'Use item', hint: 'Throw a grenade, or use another item they carry' },
  conversation: { label: 'Conversation', hint: 'Start a conversation or cutscene' },
  script: { label: 'Script', hint: 'Run one of the game\u2019s scripts' },
};

/** How long a new clip lasts, for one that has a length. */
export const NEW_CLIP_SECONDS = 3;
/** The shortest a clip can be made. */
export const MIN_CLIP_SECONDS = 0.1;

/** Where an actor stands and which way it faces (its rotation.z), and where the sequence ends, for a new clip. */
export interface ClipContext { pos?: Vec3Tuple; facing?: number; end?: number }

const round = (n: number, places = 3) => Math.round(n * 10 ** places) / 10 ** places;

/** A new clip of a type at `t`. It can play as it is, except for those that need a name typed in. */
export function defaultClip(type: ClipType, t: number, context: ClipContext = {}): New<Clip> {
  const time = round(Math.max(0, t));
  const room = (context.end ?? Infinity) - time;
  // Up to the end of the sequence, when there is some of it left.
  const length = room >= MIN_CLIP_SECONDS * 5 ? round(Math.min(NEW_CLIP_SECONDS, room)) : NEW_CLIP_SECONDS;
  const span = { t: time, length };
  const pos: Vec3Tuple = context.pos ? [round(context.pos[0]), round(context.pos[1]), round(context.pos[2])] : [0, 0, 0];
  const facing = context.facing !== undefined ? round(context.facing, 5) : undefined;
  switch (type) {
    case 'title': return { ...span, type, text: 'Title', size: 0.09, fadeIn: 0.5, fadeOut: 0.5 };
    case 'image': return { ...span, type, image: 'logo', size: 0.3 };
    case 'bars': return { ...span, type, aspect: 2.39, fadeIn: 0.5, fadeOut: 0.5 };
    case 'solid': return { ...span, type };
    case 'filter': return { ...span, type, filter: { preset: 'blackAndWhite' }, fadeIn: 0.5, fadeOut: 0.5 };
    case 'speed': return { ...span, type, value: 0.5, fadeIn: 0.5, fadeOut: 0.5 };
    case 'sound': return { ...span, type, sound: '' };
    case 'gameSound': return { ...span, type, music: 0, fadeIn: 0.5, fadeOut: 0.5 };
    case 'roomEcho': return { ...span, type, echo: { type: 'none' }, fadeIn: 0.5, fadeOut: 0.5 };
    case 'walkTo': return { t: time, type, pos };
    case 'move': return facing === undefined ? { t: time, type, pos } : { t: time, type, pos, facing };
    case 'anim': return { t: time, type, anim: 106 };
    case 'face': return { t: time, type, facing: facing ?? 0 };
    case 'flourish': return { t: time, type };
    case 'attack': return { t: time, type, target: '' };
    case 'cast': return { t: time, type, spell: 0, target: 'pc' };
    case 'use': return { t: time, type, target: '' };
    case 'useItem': return { t: time, type, item: '' };
    case 'conversation': return { t: time, type };
    case 'script': return { t: time, type, script: '' };
  }
}

/** Seconds a fade to or from black takes. */
export const FADE_SECONDS = 1;

/** A fade as a clip: out to black from `t` until `end`, or in from black at `t`. */
export function fadeClip(dir: 'in' | 'out', t: number, end = t + FADE_SECONDS): New<SolidClip> {
  const length = round(dir === 'in' ? Math.min(FADE_SECONDS, Math.max(MIN_CLIP_SECONDS, end - t)) : Math.max(MIN_CLIP_SECONDS, end - t));
  return { t: round(Math.max(0, t)), length, type: 'solid', ...(dir === 'in' ? { fadeOut: length } : { fadeIn: Math.min(FADE_SECONDS, length) }) };
}

// --- length ----------------------------------------------------------------------

/** Does the clip last from its start to its end (all but what an actor does). */
export function isSpan(clip: Clip): clip is OverlayClip | EffectClip | SoundTrackClip {
  return CLIP_KIND[clip.type] !== 'actor';
}

/** Does the clip last the whole sequence, whatever its shots. */
export function isWhole(clip: Clip): boolean {
  return isSpan(clip) && !!clip.whole;
}

/** Can the clip be given a length. */
export function hasLength(clip: Clip): boolean {
  return isSpan(clip) || clip.type === 'anim' || clip.type === 'flourish';
}

/** How many seconds a clip lasts by its own settings; undefined when that is up to who plays it. */
export function clipLength(clip: Clip): number | undefined {
  if (isSpan(clip)) return clip.length;
  if (clip.type === 'anim') return clip.length ? clip.length : undefined;
  return clip.type === 'flourish' ? clip.length : undefined;
}

/** Give a clip another length. `natural` is what an animation takes by itself, where the length is left out again. */
export function setClipLength(clip: Clip, seconds: number, natural?: number): void {
  if (!hasLength(clip) || !Number.isFinite(seconds)) return;
  const c = clip as { length?: number; whole?: true };
  delete c.whole;
  if (natural !== undefined && !isSpan(clip) && Math.abs(seconds - natural) < 1e-3) delete c.length;
  else c.length = round(Math.max(MIN_CLIP_SECONDS, seconds));
}

/** The earliest a clip can be made to start: a sound has nothing before the start of its file. */
export function earliestStart(clip: Clip): number {
  return clip.type === 'sound' ? Math.max(0, round(clip.t - (clip.from ?? 0))) : 0;
}

/** Move the start of a clip that has an end to `t`, keeping its end where it is. What is left of a sound plays when it did. */
export function trimClipStart(clip: Clip, t: number): void {
  if (!isSpan(clip) || !Number.isFinite(t)) return;
  const end = clip.t + clip.length;
  const was = clip.t;
  delete clip.whole;
  clip.t = round(Math.max(earliestStart(clip), Math.min(end - MIN_CLIP_SECONDS, t)));
  clip.length = round(end - clip.t, 6);
  if (clip.type !== 'sound') return;
  const from = round(Math.max(0, (clip.from ?? 0) + clip.t - was));
  if (from) clip.from = from; else delete clip.from;
}

/** Seconds until an overlay has come in all the way. */
export function clipInSeconds(clip: Clip): number {
  if (!isSpan(clip)) return 0;
  return Math.max(clip.fadeIn ?? 0, clip.type === 'title' || clip.type === 'image' ? clip.moveIn?.length ?? 0 : 0);
}

const EPSILON = 1e-6;

/**
 * How much of a clip shows at `t`: 0 when it is not on, up to 1 past its
 * fade-in, easing in and out. One that lasts to the end of the sequence
 * (`total`) stays on for whatever is held there.
 */
export function clipWeight(clip: { t: number; length: number; fadeIn?: number; fadeOut?: number }, t: number, total: number): number {
  const end = clip.t + clip.length;
  if (t < clip.t - EPSILON || (t >= end - EPSILON && end < total - EPSILON)) return 0;
  const inside = clip.fadeIn ? (t - clip.t) / clip.fadeIn : 1;
  const left = clip.fadeOut ? (end - t) / clip.fadeOut : 1;
  const u = Math.max(0, Math.min(1, inside, left));
  return u * u * (3 - 2 * u);
}

// --- names -----------------------------------------------------------------------

export interface ClipAnimation {
  /** The ANIMATION_* constant. */
  id: number;
  name: string;
  /** Loops until its length ends (the others play once). */
  loop: boolean;
}

/** The ANIMATION_* constants a script can play, looping (below 100) then once-off. */
export const CLIP_ANIMATIONS: readonly ClipAnimation[] = [
  [0, 'Pause'], [1, 'Pause 2'], [24, 'Pause 3'], [12, 'Pause, tired'], [13, 'Pause, drunk'], [2, 'Listen'], [3, 'Meditate'],
  [4, 'Worship'], [5, 'Talk'], [6, 'Talk, pleading'], [7, 'Talk, forceful'], [8, 'Talk, laughing'], [9, 'Talk, sad'],
  [27, 'Talk, injured'], [28, 'Listen, injured'], [31, 'Kneel, talk angry'], [32, 'Kneel, talk sad'], [10, 'Get low'],
  [11, 'Get mid'], [14, 'Flirt'], [15, 'Use computer'], [16, 'Dance'], [17, 'Dance 2'], [18, 'Horror'], [19, 'Ready'],
  [20, 'Deactivate'], [21, 'Spasm'], [22, 'Sleep'], [23, 'Prone'], [25, 'Weld'], [26, 'Dead'], [30, 'Dead, prone'],
  [29, 'Treat injured'],
  [100, 'Head turn left'], [101, 'Head turn right'], [102, 'Scratch head'], [103, 'Bored'], [104, 'Salute'], [105, 'Bow'],
  [106, 'Greeting'], [107, 'Taunt'], [108, 'Victory 1'], [109, 'Victory 2'], [110, 'Victory 3'], [112, 'Inject'],
  [113, 'Use computer (once)'], [114, 'Persuade'], [115, 'Activate'], [116, 'Choke'], [117, 'Throw high'],
  [118, 'Throw low'], [119, 'Custom'], [120, 'Treat injured (once)'], [123, 'Dive roll'],
].map(([id, name]) => ({ id: id as number, name: name as string, loop: (id as number) < 100 }));

/** A short line for what a clip does, for the timeline ('' when its type says it all). */
export function clipSummary(clip: Clip): string {
  switch (clip.type) {
    case 'title': return (clip.text.trim() || clip.second?.trim() || '').split('\n')[0];
    case 'image': return clip.image;
    case 'bars': return `${clip.aspect}:1`;
    case 'solid': return clip.fadeIn && clip.fadeOut ? 'fade out and in' : clip.fadeIn ? 'fade out' : clip.fadeOut ? 'fade in' : '';
    case 'filter': return filterName(clip.filter, effectName);
    case 'sound': return clip.sound;
    case 'gameSound': return gameSoundSummary(clip);
    case 'roomEcho': return echoSummary(clip, echoName);
    case 'speed': return `\u00d7${clip.value}`;
    case 'anim': return CLIP_ANIMATIONS.find((a) => a.id === clip.anim)?.name ?? String(clip.anim);
    case 'attack': case 'use': return clip.target ? `\u2192 ${clip.target}` : '';
    case 'useItem': return clip.target ? `${clip.item} \u2192 ${clip.target}` : clip.item;
    case 'cast': return typeof clip.target === 'string' ? `${clip.spell} \u2192 ${clip.target}` : String(clip.spell);
    case 'face': return typeof clip.toward === 'string' ? `\u2192 ${clip.toward}` : '';
    case 'walkTo': return clip.run ? 'run' : '';
    case 'script': return clip.script;
    case 'conversation': return clip.dialog ?? '';
    default: return '';
  }
}

/**
 * Which row of its track each item goes on, so that none covers another: the
 * first row that is clear at the item's start. Items are given left to right.
 */
export function stackRows(items: ReadonlyArray<{ start: number; width: number }>, gap = 4): number[] {
  const ends: number[] = [];
  return items.map(({ start, width }) => {
    let row = ends.findIndex((end) => end + gap <= start);
    if (row < 0) row = ends.length;
    ends[row] = start + width;
    return row;
  });
}

/** The nearest of `points` to `t` within `reach`, or undefined when none is that near. */
export function snapPoint(t: number, points: readonly number[], reach: number): number | undefined {
  let best: number | undefined;
  for (const point of points) {
    const off = Math.abs(point - t);
    if (off <= reach && (best === undefined || off < Math.abs(best - t))) best = point;
  }
  return best;
}
