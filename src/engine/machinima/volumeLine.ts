import type { MachinimaSequence, SoundClip, VolumePoint } from "@engine/machinima/MachinimaSequence";
import { findClip } from "@engine/machinima/tracks";

/**
 * How loud a sound is along the way: points on a line, each a time in the
 * file and a part of the clip's volume. As they are in the file's time, a
 * point stays on the same moment of the sound when its clip is moved, trimmed
 * or split.
 *
 * @file volumeLine.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** How near two points can be, in seconds. */
export const POINT_GAP = 0.01;

const round = (n: number) => Math.round(n * 1000) / 1000;

/** The part of the clip's volume at a time in the file: in a straight line from point to point, and level before the first and after the last. */
export function volumeAt(points: readonly VolumePoint[] | undefined, at: number): number {
  if (!points?.length) return 1;
  const next = points.findIndex((point) => point.at >= at);
  if (next < 0) return points[points.length - 1].level;
  if (next === 0) return points[0].level;
  const [a, b] = [points[next - 1], points[next]];
  return a.level + ((b.level - a.level) * (at - a.at)) / (b.at - a.at);
}

/** Where in the file a time of the sequence is. A loop counts on past the end of the file. */
export function fileTime(clip: Pick<SoundClip, 't' | 'from'>, t: number): number {
  return (clip.from ?? 0) + t - clip.t;
}

const keep = (clip: SoundClip, points: VolumePoint[]) => {
  if (points.length) clip.points = points; else delete clip.points;
};

/** Put a point on the line, by default where the line is already. One that is there already is changed. Returns its index. */
export function addVolumePoint(clip: SoundClip, at: number, level?: number): number {
  const time = round(Math.max(0, at));
  const value = round(Math.max(0, Math.min(1, level ?? volumeAt(clip.points, time))));
  const points = [...(clip.points ?? [])];
  const near = points.findIndex((point) => Math.abs(point.at - time) < POINT_GAP);
  if (near >= 0) {
    if (level !== undefined) points[near] = { ...points[near], level: value };
    keep(clip, points);
    return near;
  }
  const before = points.findIndex((point) => point.at > time);
  const index = before < 0 ? points.length : before;
  points.splice(index, 0, { at: time, level: value });
  keep(clip, points);
  return index;
}

/** Move a point, as far as the ones beside it. */
export function moveVolumePoint(clip: SoundClip, index: number, at: number, level: number): void {
  const points = [...(clip.points ?? [])];
  if (!points[index]) return;
  const low = index > 0 ? points[index - 1].at + POINT_GAP : 0;
  const high = index < points.length - 1 ? points[index + 1].at - POINT_GAP : Infinity;
  points[index] = { at: round(Math.max(low, Math.min(high, at))), level: round(Math.max(0, Math.min(1, level))) };
  keep(clip, points);
}

export function removeVolumePoint(clip: SoundClip, index: number): void {
  keep(clip, (clip.points ?? []).filter((_, i) => i !== index));
}

// --- dipping under voices --------------------------------------------------------

/** How low a sound goes under a voice, and the seconds it takes to go down before it and to come back after. */
export const DIP = { level: 0.3, down: 0.4, up: 0.8 };

export interface DipOptions {
  /** Is a clip somebody speaking. */
  isVoice: (clip: SoundClip) => boolean;
  /** The length of a file, or undefined when it is not known. */
  durationOf: (sound: string) => number | undefined;
}

/** When voices are heard on the sound tracks, joined where the sound would only just have come back between two. */
export function voiceTimes(sequence: Pick<MachinimaSequence, 'tracks'>, { isVoice, durationOf }: DipOptions): Array<{ start: number; end: number }> {
  const heard = sequence.tracks.flatMap((track) => (track.kind === 'sound' && !track.muted ? track.clips : []))
    .flatMap((clip) => {
      if (clip.type !== 'sound' || !clip.sound || !isVoice(clip)) return [];
      const left = clip.loop ? Infinity : (durationOf(clip.sound) ?? Infinity) - (clip.from ?? 0);
      return left > 0 ? [{ start: clip.t, end: clip.t + Math.min(clip.length, left) }] : [];
    })
    .sort((a, b) => a.start - b.start);
  const joined: Array<{ start: number; end: number }> = [];
  for (const span of heard) {
    const last = joined[joined.length - 1];
    if (last && span.start - last.end <= DIP.down + DIP.up) last.end = Math.max(last.end, span.end);
    else joined.push({ ...span });
  }
  return joined;
}

/**
 * Turn a sound down wherever a voice on the sound tracks is heard over it.
 * It becomes ordinary points, which take the place of those already there, so
 * doing it again after a voice was added only adds that one. Returns how many
 * times the sound goes down.
 */
export function dipUnderVoices(sequence: Pick<MachinimaSequence, 'tracks'>, id: string, options: DipOptions): number {
  const clip = findClip(sequence as MachinimaSequence, id)?.clip;
  if (clip?.type !== 'sound') return 0;
  const over = voiceTimes(sequence, { ...options, isVoice: (other) => other.id !== id && options.isVoice(other) })
    .filter(({ start, end }) => end > clip.t && start < clip.t + clip.length);
  const was = clip.points ?? [];
  let points = [...was];
  for (const span of over) {
    const start = fileTime(clip, span.start), end = fileTime(clip, span.end);
    const from = start - DIP.down, to = end + DIP.up;
    const before = volumeAt(was, from), after = volumeAt(was, to);
    points = points.filter(({ at }) => at < from - POINT_GAP || at > to + POINT_GAP);
    const low = Math.min(before, after, DIP.level);
    points.push(...[{ at: from, level: before }, { at: start, level: low }, { at: end, level: low }, { at: to, level: after }].filter(({ at }) => at >= 0));
    // It started before the file does, so it is down from the first moment.
    if (start < 0 && end > 0) points.push({ at: 0, level: low });
  }
  points = points.map(({ at, level }) => ({ at: round(at), level: round(level) })).sort((a, b) => a.at - b.at);
  keep(clip, points.filter((point, i) => i === 0 || point.at - points[i - 1].at >= POINT_GAP / 2));
  return over.length;
}

/** Problems with a clip's points. */
export function checkVolumePoints(points: unknown, where: string, errors: string[]): void {
  const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  if (!Array.isArray(points)) { errors.push(`${where} must be a list of { at, level }`); return; }
  points.forEach((point, i) => {
    if (!isNum(point?.at) || point.at < 0) errors.push(`${where}[${i}].at must be seconds \u2265 0 into the file`);
    else if (i > 0 && isNum(points[i - 1]?.at) && point.at <= points[i - 1].at) errors.push(`${where}[${i}].at must come after the point before it`);
    if (!isNum(point?.level) || point.level < 0 || point.level > 1) errors.push(`${where}[${i}].level must be from 0 to 1`);
  });
}
