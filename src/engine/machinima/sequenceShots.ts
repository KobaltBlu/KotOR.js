import type { CameraKey, CameraShot, Clip, ClipTrack, EaseName, MachinimaSequence, New } from "@engine/machinima/MachinimaSequence";
import { MIN_CLIP_SECONDS, isSpan, isWhole } from "@engine/machinima/clips";
import { cameraTrack, clipTracks, coverWhole, newId } from "@engine/machinima/tracks";

/**
 * The shots of a sequence. They play end to end from the start, each for its
 * own length, and the sequence ends with the last one. A shot needs only one
 * key: the camera holds still before the first and after the last.
 *
 * A key outside its shot's time is trimmed: it does not show on the timeline,
 * but still shapes the move, so splitting a shot does not change it and a
 * shot made shorter gets its move back when made longer again.
 *
 * Changing a shot's length, or adding or removing one, moves everything after
 * it, along with the clips there. A clip that lasts across a change gets
 * longer or shorter with it. Clips on locked tracks, and on tracks that do not
 * follow the shots, stay where they are. One that lasts the whole sequence
 * always does.
 *
 * @file sequenceShots.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** How long a new shot lasts. */
export const NEW_SHOT_SECONDS = 3;
/** The shortest a shot can be made. */
export const MIN_SHOT_SECONDS = 0.1;

const EPSILON = 1e-6;
/** How far before the next shot a clip is put when its part of a shot is cut off. */
const CLIP_INSET = 0.05;
/** How far before a cut the camera is held to look at a key on the cut. */
const LOOK_INSET = 0.0004;

/** Added-up times, without the crumbs of floating point. */
const clean = (n: number): number => Math.round(n * 1e9) / 1e9;
const milli = (n: number): number => Math.round(n * 1000) / 1000;

type TracksOf = Pick<MachinimaSequence, 'tracks'>;

/** A shot to add; it and its keys get their ids then. */
export type NewShot = Omit<CameraShot, 'id' | 'keys'> & { id?: string; keys: Array<New<CameraKey>> };

/** A shot with its place in the sequence. */
export interface ShotRange {
  index: number;
  id: string;
  start: number;
  end: number;
  shot: CameraShot;
}

/** A key with the shot it is in. `t` is its time in the sequence. */
export interface KeyPlace { range: ShotRange; key: CameraKey; index: number; t: number }

export function shotRanges(sequence: TracksOf | null | undefined): ShotRange[] {
  let start = 0;
  return (cameraTrack(sequence)?.shots ?? []).map((shot, index) => {
    const range: ShotRange = { index, id: shot.id, start, end: clean(start + shot.length), shot };
    start = range.end;
    return range;
  });
}

/** The shot on screen at `t`: at a cut, the one that begins there. Times off the sequence give the nearest. */
export function shotAt(shots: readonly ShotRange[], t: number): ShotRange | undefined {
  let found = shots[0];
  for (const shot of shots) if (shot.start <= t + 1e-8) found = shot;
  return found;
}

/** Is the shot filmed by the game's own camera, so its keys are not used. */
export function isGameShot(shot: CameraShot | undefined): boolean {
  return shot?.camera === 'game';
}

export function findKey(sequence: TracksOf | null | undefined, id: string | null | undefined): KeyPlace | undefined {
  for (const range of shotRanges(sequence)) {
    const index = range.shot.keys.findIndex((k) => k.id === id);
    if (index >= 0) return { range, key: range.shot.keys[index], index, t: clean(range.start + range.shot.keys[index].t) };
  }
  return undefined;
}

/** The key is within its shot's time, not trimmed off. */
export function isKeyShown(shot: CameraShot, key: CameraKey): boolean {
  return key.t >= -EPSILON && key.t <= shot.length + EPSILON;
}

/** The keys that show and are used, in time order; a key's place in this list is its number in the studio. */
export function shownKeys(sequence: TracksOf | null | undefined): KeyPlace[] {
  return shotRanges(sequence).flatMap((range) => (isGameShot(range.shot) ? [] : range.shot.keys
    .map((key, index) => ({ range, key, index, t: clean(range.start + key.t) }))
    .filter(({ key }) => isKeyShown(range.shot, key))));
}

/** The time to hold the camera at to see a key: just before the cut for one at the end of its shot. */
export function keyViewTime(sequence: TracksOf, id: string): number {
  const place = findKey(sequence, id);
  if (!place) return 0;
  const { range, t } = place;
  const cut = range.index < shotRanges(sequence).length - 1 ? range.end - LOOK_INSET : range.end;
  return Math.max(range.start, Math.min(cut, t));
}

export function sortKeys(shot: CameraShot): void {
  shot.keys.sort((a, b) => a.t - b.t);
}

// --- what goes along ------------------------------------------------------------

/** The tracks whose clips go along with the shots. */
function followers(sequence: TracksOf): ClipTrack[] {
  return clipTracks(sequence).filter((track) => track.follow !== false && !track.locked);
}

const endOf = (clip: Clip): number => clean(clip.t + (isSpan(clip) ? clip.length : 0));

/**
 * Give every clip that follows new times. `at` says where a time goes; `end`
 * is set for the end of a clip, which on a cut belongs to the shot before.
 */
function retime(sequence: TracksOf, at: (t: number, end: boolean) => number): void {
  for (const track of followers(sequence)) {
    for (const clip of track.clips as Clip[]) {
      const end = endOf(clip);
      const start = Math.max(0, clean(at(clip.t, false)));
      if (isSpan(clip)) clip.length = Math.max(MIN_CLIP_SECONDS, clean(at(end, true) - start));
      clip.t = start;
    }
    (track.clips as Clip[]).sort((a, b) => a.t - b.t);
  }
}

/** Open (or close, when negative) `by` seconds at `at`, moving what comes after. */
function shift(sequence: TracksOf, at: number, by: number): void {
  retime(sequence, (t, end) => (end ? t > at + EPSILON : t >= at - EPSILON) ? t + by : t);
}

// --- edits ----------------------------------------------------------------------

function insertShot(sequence: MachinimaSequence, index: number, shot: NewShot): CameraShot {
  const track = cameraTrack(sequence)!;
  const next = shotRanges(sequence)[index];
  if (next) shift(sequence, next.start, shot.length);
  const added: CameraShot = { ...shot, id: newId(), keys: shot.keys.map((key) => ({ ...key, id: newId() })) };
  sortKeys(added);
  track.shots.splice(index, 0, added);
  coverWhole(sequence);
  return added;
}

/** Where the last clip ends, for a first shot that has to cover them. */
function lastClip(sequence: MachinimaSequence): number {
  return Math.max(0, ...clipTracks(sequence).flatMap((track) => (track.clips as Clip[]).filter((clip) => !isWhole(clip)).map(endOf)));
}

/** Add a shot after shot `after` (default the last): with a key, or filmed by the game's camera without one. */
export function addShot(sequence: MachinimaSequence, key: New<CameraKey> | null, after: number = Infinity, length: number = NEW_SHOT_SECONDS): CameraShot {
  const count = cameraTrack(sequence)!.shots.length;
  const at = count ? Math.max(0, Math.min(count - 1, after)) + 1 : 0;
  const shot: NewShot = {
    // The first shot covers the clips already there.
    length: count ? length : Math.max(length, milli(lastClip(sequence))),
    keys: key ? [{ ...key, t: 0 }] : [],
  };
  if (!key) shot.camera = 'game';
  return insertShot(sequence, at, shot);
}

/**
 * Give a shot another length. Its keys keep their times; those past the new
 * end are trimmed. Clips in a part cut off move back to the end of the shot.
 * With `clips` false only the camera changes, and every clip keeps its time.
 */
export function setShotLength(sequence: MachinimaSequence, id: string, seconds: number, clips = true): void {
  const shots = shotRanges(sequence);
  const range = shots.find((s) => s.id === id);
  if (!range || !Number.isFinite(seconds)) return;
  const length = Math.max(MIN_SHOT_SECONDS, milli(seconds));
  const by = clean(length - range.shot.length);
  if (!by) return;
  const isLast = range.index === shots.length - 1;
  const end = clean(range.start + length);
  if (clips) {
    const latest = isLast ? end : Math.max(range.start, clean(end - CLIP_INSET));
    retime(sequence, (t, isEnd) => {
      if (isEnd) {
        // On the end of the shot it goes along with it; one past the end of the sequence shows no more either way.
        if (t >= range.end - EPSILON) return t + by;
        return t > range.start + EPSILON ? Math.min(t, end) : t;
      }
      // One on the last shot's end is still in it; on a cut it belongs to the next shot.
      const inside = isLast ? t <= range.end + EPSILON : t < range.end - EPSILON;
      if (inside) return t > latest && t > range.start ? latest : t;
      return t + by;
    });
  }
  range.shot.length = length;
  coverWhole(sequence);
}

/**
 * Take `by` seconds off the front of a shot, or add them when negative. The
 * rest of the shot and everything after it move up, so its picture and the
 * clips in it stay together. A clip on the shot's start stays there.
 */
export function trimShotStart(sequence: MachinimaSequence, id: string, by: number, clips = true): void {
  const range = shotRanges(sequence).find((s) => s.id === id);
  if (!range || !Number.isFinite(by)) return;
  const { shot, start } = range;
  const cut = clean(Math.min(shot.length - MIN_SHOT_SECONDS, milli(by)));
  if (!cut) return;
  for (const key of shot.keys) key.t = clean(key.t - cut);
  if (clips) retime(sequence, (t) => (t > start + EPSILON ? Math.max(start, t - cut) : t));
  shot.length = clean(shot.length - cut);
  coverWhole(sequence);
}

/** The order shots would be in with `moved` put together after `to` of the others. */
export function shotOrder(count: number, moved: readonly number[], to: number): number[] {
  const all = Array.from({ length: count }, (_, i) => i);
  const rest = all.filter((i) => !moved.includes(i));
  rest.splice(Math.max(0, Math.min(rest.length, to)), 0, ...all.filter((i) => moved.includes(i)));
  return rest;
}

/**
 * Put shots together after `to` of the others, with the clips during them (or
 * without, when `clips` is false). A clip that lasts past its shot belongs to
 * the whole film more than to the shot, so it stays.
 */
export function moveShots(sequence: MachinimaSequence, ids: readonly string[], to: number, clips = true): void {
  const track = cameraTrack(sequence);
  const shots = shotRanges(sequence);
  const order = shotOrder(shots.length, shots.filter((s) => ids.includes(s.id)).map((s) => s.index), to);
  if (!track || order.every((was, i) => was === i)) return;
  const starts: number[] = [];
  let start = 0;
  for (const i of order) { starts[i] = start; start = clean(start + shots[i].shot.length); }
  if (clips) {
    const total = shots[shots.length - 1].end;
    for (const { clips: list } of followers(sequence)) {
      for (const clip of list as Clip[]) {
        // One past the end of the last shot is in no shot.
        if (clip.t > total + EPSILON) continue;
        const range = shotAt(shots, clip.t)!;
        if (isSpan(clip) && endOf(clip) > range.end + EPSILON) continue;
        let into = clip.t - range.start;
        // On the end of the last shot it would fall in the next one, once there is one.
        if (clip.t > range.end - EPSILON && order[order.length - 1] !== range.index) into = Math.max(0, range.shot.length - CLIP_INSET);
        clip.t = clean(starts[range.index] + into);
      }
      (list as Clip[]).sort((a, b) => a.t - b.t);
    }
  }
  track.shots = order.map((i) => shots[i].shot);
}

/** Add shots after shot `after` (default the last). Returns them. */
export function insertShots(sequence: MachinimaSequence, after: number, added: ReadonlyArray<NewShot>): CameraShot[] {
  const at = Math.max(0, Math.min(cameraTrack(sequence)!.shots.length, after + 1));
  return added.map((shot, i) => insertShot(sequence, at + i, shot));
}

/** The clips during a shot, which are deleted along with it: those that start in it and, if they show for a time, end in it. */
export function shotClips(sequence: MachinimaSequence, id: string): Array<{ track: ClipTrack; clip: Clip }> {
  const shots = shotRanges(sequence);
  const range = shots.find((s) => s.id === id);
  if (!range) return [];
  const upTo = range.index === shots.length - 1 ? range.end + EPSILON : range.end - EPSILON;
  return followers(sequence).flatMap((track) => (track.clips as Clip[])
    .filter((clip) => !isWhole(clip) && clip.t >= range.start - EPSILON && clip.t < upTo && (!isSpan(clip) || endOf(clip) <= range.end + EPSILON))
    .map((clip) => ({ track, clip })));
}

/** Delete a shot and the clips during it, and close the gap. The only shot leaves its clips. Returns how many clips went. */
export function removeShot(sequence: MachinimaSequence, id: string): number {
  const track = cameraTrack(sequence);
  const range = shotRanges(sequence).find((s) => s.id === id);
  if (!track || !range) return 0;
  if (track.shots.length === 1) { track.shots = []; return 0; }
  const gone = new Set(shotClips(sequence, id).map(({ clip }) => clip));
  for (const t of clipTracks(sequence)) if ((t.clips as Clip[]).some((c) => gone.has(c))) (t as { clips: Clip[] }).clips = (t.clips as Clip[]).filter((c) => !gone.has(c));
  // What lasts past either side of the shot loses the part that was in it.
  retime(sequence, (t) => (t <= range.start ? t : Math.max(range.start, t - range.shot.length)));
  track.shots.splice(range.index, 1);
  coverWhole(sequence);
  return gone.size;
}

function copyShot(shot: CameraShot): CameraShot {
  return JSON.parse(JSON.stringify(shot)) as CameraShot;
}

/** Add a copy of a shot after it (the camera only, not its clips). */
export function duplicateShot(sequence: MachinimaSequence, id: string): CameraShot | undefined {
  const range = shotRanges(sequence).find((s) => s.id === id);
  if (!range) return undefined;
  const copy = copyShot(range.shot);
  // The way into the shot stays with the first of them.
  delete copy.transition;
  return insertShot(sequence, range.index + 1, copy);
}

/** A shot can be split at `t`: both halves would be long enough. */
export function canSplitAt(shots: readonly ShotRange[], t: number): boolean {
  const shot = shotAt(shots, t);
  return !!shot && t - shot.start >= MIN_SHOT_SECONDS - EPSILON && shot.end - t >= MIN_SHOT_SECONDS - EPSILON;
}

/** Split the shot at `t` in two that play exactly as it did. Returns the second, or null when it is too close to an end. */
export function splitShot(sequence: MachinimaSequence, t: number): CameraShot | null {
  const track = cameraTrack(sequence);
  const shots = shotRanges(sequence);
  const range = shotAt(shots, t);
  if (!track || !range || !canSplitAt(shots, t)) return null;
  const { shot } = range;
  const into = clean(t - range.start);
  const second = copyShot(shot);
  second.id = newId();
  delete second.transition;
  for (const key of second.keys) { key.id = newId(); key.t = clean(key.t - into); }
  const last = second.keys.length - 1;
  if (last >= 0 && second.keys[last].t <= EPSILON) {
    // The camera has stopped: the second half only holds its last view.
    second.keys = [{ ...second.keys[last], t: 0 }];
  } else if (shot.keys.length && shot.keys[0].t > into) {
    // It has not started: the first half only holds its first view.
    shot.keys = [{ ...shot.keys[0], t: 0 }];
  }
  second.length = clean(shot.length - into);
  shot.length = into;
  if (shot.transition && shot.transition.length > into) shot.transition.length = into;
  // What comes after the split stays where it is, so nothing moves along.
  track.shots.splice(range.index + 1, 0, second);
  return second;
}

/** Delete a key. A shot's only key takes the shot with it (unless the game films it); returns whether it did. */
export function removeKey(sequence: MachinimaSequence, id: string): boolean {
  const place = findKey(sequence, id);
  if (!place) return false;
  const { shot } = place.range;
  if (shot.keys.length === 1 && !isGameShot(shot)) { removeShot(sequence, shot.id); return true; }
  shot.keys.splice(place.index, 1);
  return false;
}

/** The easing every key of a shot has, or null when they differ. */
export function shotEase(shot: CameraShot): EaseName | null {
  const eases = new Set(shot.keys.map((k) => k.ease ?? 'linear'));
  return eases.size === 1 ? [...eases][0] : null;
}

/** Ease every move in a shot the same way. */
export function setShotEase(shot: CameraShot, ease: EaseName): void {
  for (const key of shot.keys) key.ease = ease;
}
