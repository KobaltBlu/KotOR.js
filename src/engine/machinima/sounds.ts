import { sequenceDuration, type GameSoundClip, type MachinimaSequence, type SoundClip, type SoundTrack } from "@engine/machinima/MachinimaSequence";
import { clipWeight } from "@engine/machinima/clips";
import { checkVolumePoints, fileTime, volumeAt } from "@engine/machinima/volumeLine";

/**
 * What a sequence's sound tracks play, and how loud the game's own sound is.
 * Both come from the time alone, so a preview started part-way hears what the
 * whole take has there. Sounds keep real time whatever the world's speed.
 *
 * @file sounds.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

const MAX_VOLUME = 2;
/** Steps a fade is played in. */
const FADE_STEPS = 24;
/** Seconds a sound takes to come in or go when it is cut, so that the cut does not click. */
const CUT_SECONDS = 0.005;

/** One sound to start, with times in seconds from now. */
export interface SoundCue {
  clip: SoundClip;
  /** When it starts. */
  at: number;
  /** Where in the file it starts. */
  offset: number;
  loop: boolean;
  /** When it stops; undefined for one that carries on to the end of the file, past the last shot. */
  until?: number;
  /** Its loudness over time, in a straight line from each to the next. */
  gain: Array<{ at: number; value: number }>;
}

const playing = (sequence: Pick<MachinimaSequence, 'tracks'>): SoundTrack[] =>
  sequence.tracks.filter((track): track is SoundTrack => track.kind === 'sound' && !track.muted);

/** Does the sequence play or turn down any sound. */
export function hasSound(sequence: Pick<MachinimaSequence, 'tracks'>): boolean {
  return playing(sequence).some((track) => track.clips.length > 0);
}

/** The sounds that a sequence plays, each once. */
export function soundNames(sequence: Pick<MachinimaSequence, 'tracks'>): string[] {
  return [...new Set(playing(sequence).flatMap((track) => track.clips.flatMap((clip) => (clip.type === 'sound' && clip.sound ? [clip.sound] : []))))];
}

/** Where in its file a sound is after `inside` seconds of its clip; null once the file is over. */
export function soundOffset(clip: Pick<SoundClip, 'from' | 'loop'>, inside: number, duration: number): number | null {
  const at = (clip.from ?? 0) + inside;
  if (!(duration > 0)) return null;
  if (clip.loop) return at % duration;
  return at < duration ? at : null;
}

/**
 * Everything to start when the sequence plays on from `t`: what is on then,
 * part-way in, and what comes later. `durationOf` gives the length of a file
 * (undefined for one that could not be loaded, which is left out). What
 * starts at `end` (an out point) or later is not played.
 */
/** Does `next` play on from where `clip` stops in the same sound (a clip that was split), so that no cut is heard. */
function playsOn(clip: SoundClip, next: SoundClip): boolean {
  return next.sound === clip.sound && !!next.loop === !!clip.loop && Math.abs(clip.t + clip.length - next.t) < 1e-3
    && Math.abs(fileTime(clip, next.t) - (next.from ?? 0)) < 2e-3 && !clip.fadeOut && !next.fadeIn;
}

export function soundsFrom(sequence: MachinimaSequence, t: number, durationOf: (sound: string) => number | undefined, end = Infinity): SoundCue[] {
  const total = sequenceDuration(sequence);
  const cues: SoundCue[] = [];
  for (const track of playing(sequence)) {
    for (const clip of track.clips) {
      if (clip.type !== 'sound' || clip.t >= end) continue;
      const duration = durationOf(clip.sound);
      if (duration === undefined) continue;
      const clipEnd = clip.t + clip.length;
      // One that lasts to the end goes on for whatever is held there.
      const open = clipEnd >= total - 1e-6 && !clip.fadeOut;
      const start = Math.max(t, clip.t);
      if (start >= clipEnd - 1e-6) continue;
      const offset = soundOffset(clip, start - clip.t, duration);
      if (offset === null) continue;
      const volume = clip.volume ?? 1;
      const level = (time: number) => volume * clipWeight(clip, time, 0) * volumeAt(clip.points, fileTime(clip, time));
      const times = [start];
      const fade = (from: number, seconds: number) => { for (let i = 1; i <= FADE_STEPS; i++) times.push(from + (seconds * i) / FADE_STEPS); };
      if (clip.fadeIn) fade(clip.t, Math.min(clip.fadeIn, clip.length));
      if (clip.fadeOut) { const seconds = Math.min(clip.fadeOut, clip.length); times.push(clipEnd - seconds); fade(clipEnd - seconds, seconds); }
      const others = track.clips.filter((other): other is SoundClip => other.type === 'sound' && other !== clip);
      /** It stops at its end, and nothing carries it on. */
      const cutOff = !open && !clip.fadeOut && !others.some((other) => playsOn(clip, other));
      if (!cutOff) times.push(clipEnd);
      for (const { at } of clip.points ?? []) times.push(clip.t + at - (clip.from ?? 0));
      const gain = [...new Set(times)].filter((time) => time >= start && time <= clipEnd).sort((a, b) => a - b)
        .map((time) => ({ at: time - t, value: level(time) }));
      if (offset > 0 && !(start === clip.t && others.some((other) => playsOn(other, clip)))) {
        const cut = Math.min(CUT_SECONDS, (clipEnd - start) / 2);
        gain.splice(0, 1, { at: start - t, value: 0 }, { at: start - t + cut, value: level(start + cut) });
      }
      if (cutOff) {
        const cut = Math.min(CUT_SECONDS, (clipEnd - start) / 2);
        gain.push({ at: clipEnd - t - cut, value: level(clipEnd - cut) }, { at: clipEnd - t, value: 0 });
      }
      gain.sort((a, b) => a.at - b.at);
      cues.push({ clip, at: start - t, offset, loop: !!clip.loop, ...(open ? {} : { until: clipEnd - t }), gain });
    }
  }
  return cues;
}

/** The parts of the game's own sound that a clip can turn down. */
export const GAME_SOUNDS = ['music', 'ambience', 'effects', 'voices'] as const;
export type GameSoundPart = typeof GAME_SOUNDS[number];

/** How loud each part of the game's own sound is at `t`, from 0 to 1. */
export function gameSoundAt(sequence: MachinimaSequence, t: number): Record<GameSoundPart, number> {
  const levels: Record<GameSoundPart, number> = { music: 1, ambience: 1, effects: 1, voices: 1 };
  const total = sequenceDuration(sequence);
  for (const track of playing(sequence).reverse()) {
    for (const clip of track.clips) {
      if (clip.type !== 'gameSound') continue;
      const weight = clipWeight(clip, t, total);
      for (const part of GAME_SOUNDS) if (clip[part] !== undefined) levels[part] += (clip[part] - levels[part]) * weight;
    }
  }
  return levels;
}

/** Problems with a sound clip's own settings. */
export function checkSound(c: Record<string, unknown>, where: string, errors: string[]): void {
  const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  if (typeof c.sound !== 'string' || !c.sound.trim()) errors.push(`${where}.sound must be the name of a sound: pick one`);
  if (c.volume !== undefined && (!isNum(c.volume) || c.volume < 0 || c.volume > MAX_VOLUME)) errors.push(`${where}.volume must be from 0 to ${MAX_VOLUME}`);
  if (c.from !== undefined && (!isNum(c.from) || c.from < 0)) errors.push(`${where}.from must be seconds \u2265 0 into the file`);
  if (c.loop !== undefined && c.loop !== true) errors.push(`${where}.loop must be true or left out`);
  if (c.voice !== undefined && c.voice !== true) errors.push(`${where}.voice must be true or left out`);
  if (c.points !== undefined) checkVolumePoints(c.points, `${where}.points`, errors);
}

export function checkGameSound(c: Record<string, unknown>, where: string, errors: string[]): void {
  for (const part of GAME_SOUNDS) {
    const level = c[part];
    if (level !== undefined && (typeof level !== 'number' || !(level >= 0 && level <= 1))) errors.push(`${where}.${part} must be from 0 to 1`);
  }
}

/** What a game sound clip turns down, in a few words. */
export function gameSoundSummary(clip: Pick<GameSoundClip, GameSoundPart>): string {
  const parts = GAME_SOUNDS.filter((part) => clip[part] !== undefined && clip[part] !== 1);
  if (!parts.length) return 'as it is';
  const levels = new Set(parts.map((part) => clip[part]));
  const level = (value: number) => (value === 0 ? 'off' : `${Math.round(value * 100)}%`);
  if (levels.size === 1) return `${parts.length === GAME_SOUNDS.length ? 'all' : parts.join(', ')} ${level(clip[parts[0]]!)}`;
  return parts.map((part) => `${part} ${level(clip[part]!)}`).join(', ');
}
