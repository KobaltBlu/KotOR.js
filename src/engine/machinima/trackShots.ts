import type { CameraKey, EaseName, MachinimaCue, MachinimaTrack, TrackShot } from "@engine/machinima/MachinimaTrack";
import { cueLaneId } from "@engine/machinima/cueLanes";
import { isLaneLocked } from "@engine/machinima/trackActors";

/**
 * The shots of a camera track. They play end to end from the start of the
 * take, each for its own length, and the take ends with the last one. Every
 * key says which shot it is in, so a shot needs only one: the camera holds
 * still before the first key and after the last.
 *
 * A key outside its shot's time is trimmed: it does not show on the timeline,
 * but still shapes the move, so splitting a shot does not change it and a
 * shot made shorter gets its move back when made longer again.
 *
 * Changing a shot's length, or adding or removing one, moves everything after
 * it, along with the cues there. Cues on locked lanes stay where they are.
 *
 * @file trackShots.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** How long a new shot lasts. */
export const NEW_SHOT_SECONDS = 3;
/** The shortest a shot can be made. */
export const MIN_SHOT_SECONDS = 0.1;

const EPSILON = 1e-6;
/** How far before the next shot a cue is put when its part of a shot is cut off. */
const CUE_INSET = 0.05;
/** How far before a cut the camera is held to look at a key on the cut. */
const LOOK_INSET = 0.0004;

/** Added-up times, without the crumbs of floating point. */
const clean = (n: number): number => Math.round(n * 1e9) / 1e9;

/** A shot with its place on the track. */
export interface ShotRange {
  index: number;
  name?: string;
  start: number;
  end: number;
  /** Its first and last key, as indices into the track's keys. */
  first: number;
  last: number;
}

type ShotsOf = Pick<MachinimaTrack, 'cameraKeys' | 'shots' | 'duration' | 'cues'>;

/** The take's length before shots had their own: as given, else to the last key or cue. */
function givenLength(track: ShotsOf): number {
  if (track.duration !== undefined && track.duration > 0) return track.duration;
  const key = track.cameraKeys[track.cameraKeys.length - 1]?.t ?? 0;
  const cue = track.cues?.length ? track.cues[track.cues.length - 1].t : 0;
  return Math.max(key, cue);
}

/**
 * The shots of keys that do not say which they are in: a new one starts where
 * two keys share a time. Returns each shot's length, and the shot of each key.
 */
function impliedShots(keys: readonly CameraKey[], total: number): { lengths: number[]; of: number[] } {
  const lengths: number[] = [];
  const of: number[] = [];
  let first = 0;
  keys.forEach((key, i) => {
    const next = keys[i + 1];
    if (next && next.t - key.t > EPSILON) return;
    const start = first ? keys[first].t : 0;
    // A take that ends before this shot begins never shows it: it is as long as its keys.
    const end = next ? next.t : total > start + EPSILON ? total : key.t;
    // A shot with no time (three keys at once) goes in with the one before; it was never seen.
    const seen = end - start > EPSILON;
    if (seen) lengths.push(clean(end - start));
    for (let k = first; k <= i; k++) of.push(Math.max(0, lengths.length - 1));
    first = i + 1;
  });
  if (!lengths.length) lengths.push(NEW_SHOT_SECONDS);
  return { lengths, of };
}

/** Every shot with its times and keys. A track not fitted yet (see fitShots) shows the shots it would get. */
export function shotRanges(track: ShotsOf | null | undefined): ShotRange[] {
  const keys = track?.cameraKeys ?? [];
  if (!track || !keys.length) return [];
  const implied = track.shots?.length ? null : impliedShots(keys, givenLength(track));
  const shots: TrackShot[] = track.shots?.length ? track.shots : implied!.lengths.map((length) => ({ length }));
  let start = 0;
  const out = shots.map((shot, index): ShotRange => {
    const range: ShotRange = { index, start, end: clean(start + shot.length), first: -1, last: -1 };
    if (shot.name) range.name = shot.name;
    start = range.end;
    return range;
  });
  keys.forEach((key, i) => {
    const range = out[implied ? implied.of[i] : key.shot ?? 0];
    if (!range) return;
    if (range.first < 0) range.first = i;
    range.last = i;
  });
  return out;
}

/** The shot on screen at `t`: at a cut, the one that begins there. Times off the track give the nearest. */
export function shotAt(shots: readonly ShotRange[], t: number): ShotRange | undefined {
  let found = shots[0];
  for (const shot of shots) if (shot.start <= t + 1e-8) found = shot;
  return found;
}

/** The shot key `index` is in. */
export function shotOfKey(shots: readonly ShotRange[], index: number): ShotRange | undefined {
  return shots.find((s) => index >= s.first && index <= s.last);
}

/** The key is within its shot's time, not trimmed off. */
export function isKeyShown(shot: ShotRange, key: CameraKey): boolean {
  return key.t >= shot.start - EPSILON && key.t <= shot.end + EPSILON;
}

/** The keys that show, as indices in track order; a key's place in this list is its number in the studio. */
export function shownKeys(track: ShotsOf | null | undefined): number[] {
  const out: number[] = [];
  for (const shot of shotRanges(track)) {
    for (let i = Math.max(0, shot.first); i <= shot.last; i++) if (isKeyShown(shot, track!.cameraKeys[i])) out.push(i);
  }
  return out;
}

/** The time to hold the camera at to see key `index`: just before the cut for one at the end of its shot. */
export function keyViewTime(track: ShotsOf, index: number): number {
  const shots = shotRanges(track);
  const shot = shotOfKey(shots, index);
  const t = track.cameraKeys[index]?.t ?? 0;
  if (!shot) return t;
  const cut = shot.index < shots.length - 1 ? shot.end - LOOK_INSET : shot.end;
  return Math.max(shot.start, Math.min(cut, t));
}

function sortKeys(track: ShotsOf): void {
  track.cameraKeys.sort((a, b) => (a.shot ?? 0) - (b.shot ?? 0) || a.t - b.t);
}

/** The cues that go along with the camera, all but those on locked lanes. */
function freeCues(track: MachinimaTrack): MachinimaCue[] {
  return (track.cues ?? []).filter((cue) => !isLaneLocked(track, cueLaneId(cue)));
}

/** Move the shots from `index` on, and the cues from `at` on, by `by` seconds. */
function shiftFrom(track: MachinimaTrack, index: number, at: number, by: number, cues = true): void {
  for (const key of track.cameraKeys) if ((key.shot ?? 0) >= index) key.t = clean(key.t + by);
  if (!cues) return;
  for (const cue of freeCues(track)) if (cue.t >= at - EPSILON) cue.t = clean(Math.max(0, cue.t + by));
  track.cues?.sort((a, b) => a.t - b.t);
}

/** Put a shot and its keys in at `index`, moving the later ones along. */
function insertShot(track: MachinimaTrack, index: number, shot: TrackShot, keys: CameraKey[]): void {
  const shots = shotRanges(track);
  if (index < shots.length) shiftFrom(track, index, shots[index].start, shot.length);
  for (const key of track.cameraKeys) if ((key.shot ?? 0) >= index) key.shot = (key.shot ?? 0) + 1;
  (track.shots ??= []).splice(index, 0, shot);
  for (const key of keys) { key.shot = index; track.cameraKeys.push(key); }
  sortKeys(track);
  delete track.duration;
}

/**
 * Make the shots and keys agree. A track from before shots had lengths gets
 * them from its cuts and its length, with the same timing and movement. Keys
 * added without a shot go in the one at their time (the last shot grows to
 * reach one past the end), and a shot left with no keys goes.
 */
export function fitShots(track: MachinimaTrack): void {
  const keys = track.cameraKeys;
  if (!keys.length || track.camera === 'game') {
    delete track.shots;
    for (const key of keys) delete key.shot;
    return;
  }
  if (!track.shots?.length) {
    keys.sort((a, b) => a.t - b.t);
    const { lengths, of } = impliedShots(keys, givenLength(track));
    track.shots = lengths.map((length) => ({ length }));
    keys.forEach((key, i) => { key.shot = of[i]; });
  } else {
    for (const key of keys) {
      if (key.shot !== undefined && track.shots[key.shot]) continue;
      const shot = shotAt(shotRanges(track), key.t)!;
      key.shot = shot.index;
      if (key.t > shot.end + EPSILON) track.shots[shot.index].length = clean(key.t - shot.start);
    }
    sortKeys(track);
    for (let i = track.shots.length - 1; i >= 0; i--) if (!keys.some((k) => k.shot === i)) dropShot(track, i);
  }
  if (track.duration !== undefined) {
    // The last shot sets the take's length. One that ends before it begins keeps its own until a shot changes.
    const shots = shotRanges(track);
    const last = shots[shots.length - 1];
    if (track.duration > last.start + EPSILON) {
      track.shots[last.index].length = clean(track.duration - last.start);
      delete track.duration;
    }
  }
}

/** Add a shot after shot `after` (default the last) with one key. Returns its index. */
export function addShot(track: MachinimaTrack, key: CameraKey, after: number = Infinity, length: number = NEW_SHOT_SECONDS): number {
  fitShots(track);
  const shots = shotRanges(track);
  if (!shots.length) {
    // The first shot covers the cues already there.
    key.t = 0;
    insertShot(track, 0, { length: Math.max(length, givenLength(track)) }, [key]);
    return 0;
  }
  const at = Math.max(0, Math.min(shots.length - 1, after));
  key.t = shots[at].end;
  insertShot(track, at + 1, { length }, [key]);
  return at + 1;
}

/**
 * Give a shot another length. Its keys keep their times; those past the new
 * end are trimmed. Cues in a part cut off move back to the end of the shot.
 * With `cues` false only the camera changes, and every cue keeps its time.
 */
export function setShotLength(track: MachinimaTrack, index: number, seconds: number, cues = true): void {
  const shots = shotRanges(track);
  const shot = shots[index];
  if (!shot || !Number.isFinite(seconds)) return;
  const length = Math.max(MIN_SHOT_SECONDS, Math.round(seconds * 1000) / 1000);
  const by = clean(length - (shot.end - shot.start));
  if (!by) return;
  const isLast = index === shots.length - 1;
  const end = clean(shot.start + length);
  if (cues && by < 0) {
    const latest = isLast ? end : Math.max(shot.start, clean(end - CUE_INSET));
    // A cue on the last shot's end is still in it; on a cut it belongs to the next shot.
    const upTo = isLast ? shot.end + EPSILON : shot.end - EPSILON;
    for (const cue of freeCues(track)) if (cue.t > latest && cue.t < upTo) cue.t = latest;
  }
  shiftFrom(track, index + 1, isLast ? shot.end + 2 * EPSILON : shot.end, by, cues);
  track.shots![index].length = length;
  delete track.duration;
}

/**
 * Take `by` seconds off the front of a shot, or add them when negative. The
 * rest of the shot and everything after it move up, so its picture and the
 * cues in it stay together. A cue on the shot's start stays there.
 */
export function trimShotStart(track: MachinimaTrack, index: number, by: number, cues = true): void {
  const shot = shotRanges(track)[index];
  if (!shot || !Number.isFinite(by)) return;
  const length = clean(shot.end - shot.start);
  const cut = clean(Math.min(length - MIN_SHOT_SECONDS, Math.round(by * 1000) / 1000));
  if (!cut) return;
  for (const key of track.cameraKeys) if ((key.shot ?? 0) >= index) key.t = clean(key.t - cut);
  if (cues) {
    for (const cue of freeCues(track)) if (cue.t > shot.start + EPSILON) cue.t = Math.max(shot.start, clean(cue.t - cut));
    track.cues?.sort((a, b) => a.t - b.t);
  }
  track.shots![index].length = clean(length - cut);
  delete track.duration;
}

/** The order shots would be in with `moved` put together after `to` of the others. */
export function shotOrder(count: number, moved: readonly number[], to: number): number[] {
  const all = Array.from({ length: count }, (_, i) => i);
  const rest = all.filter((i) => !moved.includes(i));
  rest.splice(Math.max(0, Math.min(rest.length, to)), 0, ...all.filter((i) => moved.includes(i)));
  return rest;
}

/**
 * Put shots together after `to` of the others, with the cues during them (or
 * without, when `cues` is false). Returns where they are afterwards.
 */
export function moveShots(track: MachinimaTrack, moved: readonly number[], to: number, cues = true): number[] {
  const shots = shotRanges(track);
  const order = shotOrder(shots.length, moved, to);
  const after = moved.map((i) => order.indexOf(i)).sort((a, b) => a - b);
  if (order.every((was, i) => was === i)) return after;
  const starts: number[] = [];
  let start = 0;
  for (const i of order) { starts[i] = start; start = clean(start + shots[i].end - shots[i].start); }
  if (cues) {
    const total = shots[shots.length - 1].end;
    for (const cue of freeCues(track)) {
      // One past the end of the take is in no shot.
      if (cue.t > total + EPSILON) continue;
      const shot = shotAt(shots, cue.t)!;
      let into = cue.t - shot.start;
      // On the end of the last shot it would fall in the next one, once there is one.
      if (cue.t > shot.end - EPSILON && order[order.length - 1] !== shot.index) into = Math.max(0, shot.end - shot.start - CUE_INSET);
      cue.t = clean(starts[shot.index] + into);
    }
    track.cues?.sort((a, b) => a.t - b.t);
  }
  for (const key of track.cameraKeys) {
    const was = key.shot ?? 0;
    key.t = clean(key.t + starts[was] - shots[was].start);
    key.shot = order.indexOf(was);
  }
  const settings = track.shots!;
  track.shots = order.map((i) => settings[i]);
  sortKeys(track);
  delete track.duration;
  return after;
}

/** Add shots after shot `after` (default the last), their keys timed from the start of each. Returns where they are. */
export function insertShots(track: MachinimaTrack, after: number, added: ReadonlyArray<{ shot: TrackShot; keys: CameraKey[] }>): number[] {
  fitShots(track);
  const count = track.shots?.length ?? 0;
  const at = Math.max(0, Math.min(count, after + 1));
  added.forEach(({ shot, keys }, i) => {
    const before = shotRanges(track)[at + i - 1];
    for (const key of keys) key.t = clean(key.t + (before?.end ?? 0));
    insertShot(track, at + i, shot, keys);
  });
  return added.map((_, i) => at + i);
}

/** Take a shot out and close the gap; its cues stay. */
function dropShot(track: MachinimaTrack, index: number): void {
  const shot = shotRanges(track)[index];
  const keys = track.cameraKeys;
  for (let i = keys.length - 1; i >= 0; i--) if (keys[i].shot === index) keys.splice(i, 1);
  shiftFrom(track, index, shot.end, shot.start - shot.end);
  for (const key of keys) if ((key.shot ?? 0) > index) key.shot! -= 1;
  track.shots!.splice(index, 1);
}

/** The cues during a shot, which are deleted along with it (none on locked lanes). */
export function shotCues(track: MachinimaTrack, index: number): MachinimaCue[] {
  const shots = shotRanges(track);
  const shot = shots[index];
  if (!shot) return [];
  const upTo = index === shots.length - 1 ? shot.end + EPSILON : shot.end - EPSILON;
  return freeCues(track).filter((cue) => cue.t >= shot.start - EPSILON && cue.t < upTo);
}

/** Delete a shot and the cues during it, and close the gap. The only shot leaves its cues. Returns how many cues went. */
export function removeShot(track: MachinimaTrack, index: number): number {
  const shots = shotRanges(track);
  const shot = shots[index];
  if (!shot) return 0;
  delete track.duration;
  if (shots.length === 1) {
    track.cameraKeys.length = 0;
    delete track.shots;
    return 0;
  }
  const gone = new Set(shotCues(track, index));
  if (track.cues) track.cues = track.cues.filter((cue) => !gone.has(cue));
  dropShot(track, index);
  return gone.size;
}

const copyKey = (key: CameraKey): CameraKey => JSON.parse(JSON.stringify(key)) as CameraKey;

/** Add a copy of a shot after it (the camera only, not its cues). Returns the copy's index. */
export function duplicateShot(track: MachinimaTrack, index: number): number {
  const shot = shotRanges(track)[index];
  if (!shot) return index;
  const keys = track.cameraKeys.slice(shot.first, shot.last + 1).map(copyKey);
  for (const key of keys) key.t = clean(key.t + shot.end - shot.start);
  insertShot(track, index + 1, { ...track.shots![index] }, keys);
  return index + 1;
}

/** A shot can be split at `t`: both halves would be long enough. */
export function canSplitAt(shots: readonly ShotRange[], t: number): boolean {
  const shot = shotAt(shots, t);
  return !!shot && t - shot.start >= MIN_SHOT_SECONDS - EPSILON && shot.end - t >= MIN_SHOT_SECONDS - EPSILON;
}

/** Split the shot at `t` in two that play exactly as it did. Returns the second one's index, or -1 when it is too close to an end. */
export function splitShot(track: MachinimaTrack, t: number): number {
  const shots = shotRanges(track);
  const shot = shotAt(shots, t);
  if (!shot || !canSplitAt(shots, t)) return -1;
  const keys = track.cameraKeys.slice(shot.first, shot.last + 1);
  let second = keys.map(copyKey);
  if (keys[keys.length - 1].t <= t + EPSILON) {
    // The camera has stopped: the second half only holds its last view.
    second = second.slice(-1);
    second[0].t = t;
  } else if (keys[0].t > t) {
    // It has not started: the first half only holds its first view.
    const still = copyKey(keys[0]);
    still.t = shot.start;
    track.cameraKeys.splice(shot.first, keys.length, still);
  }
  const { length, ...rest } = track.shots![shot.index];
  // The time after the split stays where it is, so nothing moves along.
  track.shots!.splice(shot.index, 1, { ...rest, length: clean(t - shot.start) }, { ...rest, length: clean(shot.start + length - t) });
  for (const key of track.cameraKeys) if ((key.shot ?? 0) > shot.index) key.shot! += 1;
  for (const key of second) { key.shot = shot.index + 1; track.cameraKeys.push(key); }
  sortKeys(track);
  delete track.duration;
  return shot.index + 1;
}

/** Delete a key. A shot's only key takes the shot with it; returns whether it did. */
export function removeKey(track: MachinimaTrack, index: number): boolean {
  const shot = shotOfKey(shotRanges(track), index);
  if (shot && shot.first === shot.last) { removeShot(track, shot.index); return true; }
  track.cameraKeys.splice(index, 1);
  return false;
}

/** The easing every key of a shot has, or null when they differ. */
export function shotEase(track: MachinimaTrack, shot: ShotRange): EaseName | null {
  const eases = new Set(track.cameraKeys.slice(shot.first, shot.last + 1).map((k) => k.ease ?? 'linear'));
  return eases.size === 1 ? [...eases][0] : null;
}

/** Ease every move in a shot the same way. */
export function setShotEase(track: MachinimaTrack, index: number, ease: EaseName): void {
  for (const key of track.cameraKeys) if (key.shot === index) key.ease = ease;
}
