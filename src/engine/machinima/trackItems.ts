import type { CameraKey, MachinimaActor, MachinimaCue, MachinimaTrack, TrackShot } from "@engine/machinima/MachinimaTrack";
import { cueLaneId } from "@engine/machinima/cueLanes";
import { findActor, isActorRef, isLaneLocked, unknownActors } from "@engine/machinima/trackActors";
import { fitShots, insertShots, isKeyShown, removeKey, removeShot, shotAt, shotCues, shotOfKey, shotRanges } from "@engine/machinima/trackShots";

/**
 * Edits to several things on a track at once: moving, deleting, copying and
 * pasting. Cues on locked lanes are left as they are.
 *
 * @file trackItems.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** Things on a track, as indices into its shots, keys and cues. */
export interface TrackItems { shots: number[]; keys: number[]; cues: number[] }

/** Something copied. Times are from the first item. */
export interface TrackClip {
  /** The keys and cues are timed from the start of their shot. */
  shots: Array<{ shot: TrackShot; keys: CameraKey[]; cues: MachinimaCue[] }>;
  keys: CameraKey[];
  cues: MachinimaCue[];
  /** The cast members these name, for a track that has no such part. */
  actors: MachinimaActor[];
}

/** The shot to paste after at time `t`: at the cut nearest to it (-1 for the start of the track). */
export function pasteAfter(track: MachinimaTrack, t: number): number {
  const shot = shotAt(shotRanges(track), t);
  if (!shot) return -1;
  return t < (shot.start + shot.end) / 2 ? shot.index - 1 : shot.index;
}

/** How near two keys of a shot can be. */
const KEY_GAP = 0.05;

function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
const clean = (n: number): number => Math.round(n * 1e6) / 1e6;
const locked = (track: MachinimaTrack, cue: MachinimaCue): boolean => isLaneLocked(track, cueLaneId(cue));

/** The cast members that keys and cues name. */
function actorsIn(keys: readonly CameraKey[], cues: readonly MachinimaCue[]): string[] {
  const tags = keys.map((key) => (key.look as { tag?: string }).tag).filter((tag): tag is string => isActorRef(tag));
  return [...tags, ...cues.flatMap((cue) => unknownActors(cue, { actors: [] }))];
}

/** Give the track the parts that pasted keys and cues need. */
function addActors(track: MachinimaTrack, clip: TrackClip, keys: readonly CameraKey[], cues: readonly MachinimaCue[]): void {
  for (const name of actorsIn(keys, cues)) {
    const actor = findActor(track, name) ? undefined : findActor(clip, name);
    if (actor) track.actors = [...(track.actors ?? []), copy(actor)];
  }
}

/** Where the take ends, or Infinity until it has a length. */
function takeEnd(track: MachinimaTrack): number {
  const shots = shotRanges(track);
  return track.duration ?? (shots.length ? shots[shots.length - 1].end : Infinity);
}

/** How far the keys and cues can move together, in seconds: keys stay in their shots and between the others there. */
export function moveLimits(track: MachinimaTrack, items: TrackItems): { min: number; max: number } {
  let min = -Infinity, max = Infinity;
  const end = takeEnd(track);
  for (const i of items.cues) {
    const cue = track.cues?.[i];
    if (!cue || locked(track, cue)) continue;
    min = Math.max(min, -cue.t);
    max = Math.min(max, Math.max(0, end - cue.t));
  }
  const shots = shotRanges(track);
  const moving = new Set(items.keys);
  for (const i of items.keys) {
    const key = track.cameraKeys[i];
    const shot = shotOfKey(shots, i);
    if (!key || !shot) continue;
    let from = shot.start, to = shot.end;
    for (let k = shot.first; k <= shot.last; k++) {
      if (moving.has(k) || k === i) continue;
      const t = track.cameraKeys[k].t;
      if (k < i) from = Math.max(from, t + KEY_GAP); else to = Math.min(to, t - KEY_GAP);
    }
    min = Math.max(min, Math.min(0, from - key.t));
    max = Math.min(max, Math.max(0, to - key.t));
  }
  return { min, max };
}

/** Move keys and cues by `by` seconds, as far as they can go. Returns where they are in the lists afterwards. */
export function moveItems(track: MachinimaTrack, items: TrackItems, by: number): TrackItems {
  const { min, max } = moveLimits(track, items);
  const step = Math.max(min, Math.min(max, by));
  const keys = items.keys.map((i) => track.cameraKeys[i]);
  const cues = items.cues.map((i) => track.cues![i]);
  for (const key of keys) key.t = clean(key.t + step);
  for (const cue of cues) if (!locked(track, cue)) cue.t = clean(cue.t + step);
  track.cues?.sort((a, b) => a.t - b.t);
  if (keys.length) fitShots(track);
  return { shots: [], keys: keys.map((key) => track.cameraKeys.indexOf(key)), cues: cues.map((cue) => track.cues!.indexOf(cue)) };
}

/**
 * Delete things. A shot takes the cues during it with it, and a shot left
 * with no keys goes too. Returns how many of each went, and how many cues
 * stayed because their lane is locked.
 */
export function removeItems(track: MachinimaTrack, items: TrackItems): { shots: number; keys: number; cues: number; kept: number } {
  const before = { shots: track.shots?.length ?? 0, cues: track.cues?.length ?? 0 };
  const cues = new Set(items.cues.map((i) => track.cues![i]));
  const keys = items.keys.map((i) => track.cameraKeys[i]);
  let kept = 0;
  for (const cue of cues) if (locked(track, cue)) { cues.delete(cue); kept++; }
  if (cues.size) track.cues = track.cues!.filter((cue) => !cues.has(cue));
  for (const index of [...items.shots].sort((a, b) => b - a)) removeShot(track, index);
  for (const key of keys) {
    const at = track.cameraKeys.indexOf(key);
    if (at >= 0) removeKey(track, at);
  }
  return { shots: before.shots - (track.shots?.length ?? 0), keys: keys.length, cues: before.cues - (track.cues?.length ?? 0), kept };
}

/** Copy things, to paste here or on another track. Of a shot that is only the camera, as `duplicateShot` has it. */
export function copyItems(track: MachinimaTrack, items: TrackItems): TrackClip {
  const ranges = shotRanges(track);
  const inOrder = (list: number[]) => [...list].sort((a, b) => a - b);
  const keys = inOrder(items.keys).map((i) => copy(track.cameraKeys[i]));
  const cues = inOrder(items.cues).map((i) => copy(track.cues![i]));
  const from = Math.min(...keys.map((k) => k.t), ...cues.map((c) => c.t));
  for (const key of keys) { key.t = clean(key.t - from); delete key.shot; }
  for (const cue of cues) cue.t = clean(cue.t - from);
  const shots = inOrder(items.shots).map((i) => {
    const { start, first, last } = ranges[i];
    return { shot: copy(track.shots![i]), keys: track.cameraKeys.slice(first, last + 1).map((k) => ({ ...copy(k), t: clean(k.t - start) })), cues: [] as MachinimaCue[] };
  });
  const names = actorsIn([...keys, ...shots.flatMap((s) => s.keys)], cues);
  const actors = (track.actors ?? []).filter((actor) => names.some((name) => findActor({ actors: [actor] }, name)));
  return { shots, keys, cues, actors: copy(actors) };
}

/** Copy things and delete them. A shot takes the cues during it along; what is on a locked lane stays. */
export function cutItems(track: MachinimaTrack, items: TrackItems): { clip: TrackClip; gone: ReturnType<typeof removeItems> } {
  const clip = copyItems(track, { ...items, cues: items.cues.filter((i) => !locked(track, track.cues![i])) });
  const ranges = shotRanges(track);
  const order = [...items.shots].sort((a, b) => a - b);
  const cues = order.map((i) => shotCues(track, i).map((cue) => ({ ...copy(cue), t: clean(cue.t - ranges[i].start) })));
  // With every shot cut, the first is deleted last, as the only one, and that leaves its cues.
  if (order.length === ranges.length && cues.length) cues[0] = [];
  clip.shots.forEach((shot, i) => { shot.cues = cues[i]; });
  const names = actorsIn([], cues.flat());
  for (const actor of track.actors ?? []) {
    if (!clip.actors.some((a) => a.name === actor.name) && names.some((name) => findActor({ actors: [actor] }, name))) clip.actors.push(copy(actor));
  }
  return { clip, gone: removeItems(track, items) };
}

/**
 * Paste a copy: its shots after shot `after`, and its keys and cues from `at`
 * on (sooner when they would run past the end of the take). A key takes the
 * place of one already at its time. Returns what was added, and how many did
 * not fit: keys past the end of the shot at `at`, and cues for locked lanes.
 */
export function pasteClip(track: MachinimaTrack, clip: TrackClip, at: number, after: number = Infinity): { items: TrackItems; left: number } {
  const items: TrackItems = { shots: [], keys: [], cues: [] };
  if (clip.shots.length) {
    const added = copy(clip.shots);
    const all = added.flatMap((s) => s.cues);
    addActors(track, clip, added.flatMap((s) => s.keys), all);
    items.shots = insertShots(track, after, added);
    const ranges = shotRanges(track);
    added.forEach((s, i) => { for (const cue of s.cues) cue.t = clean(cue.t + ranges[items.shots[i]].start); });
    const free = all.filter((cue) => !locked(track, cue));
    if (free.length) track.cues = [...(track.cues ?? []), ...free].sort((a, b) => a.t - b.t);
    return { items, left: all.length - free.length };
  }
  let left = 0;
  const end = takeEnd(track);
  const last = Math.max(0, ...clip.cues.map((c) => c.t));
  const exact = Math.max(0, Math.min(at, end - last));
  const keys: CameraKey[] = [];
  const shot = shotAt(shotRanges(track), exact);
  const from = Math.round(exact * 1000) / 1000;
  for (const key of copy(clip.keys)) {
    key.t = clean(from + key.t);
    if (shot) {
      if (!isKeyShown(shot, key)) { left++; continue; }
      const there = track.cameraKeys.findIndex((k) => k.shot === shot.index && !keys.includes(k) && Math.abs(k.t - key.t) < KEY_GAP - 1e-6);
      if (there >= 0) track.cameraKeys.splice(there, 1);
      key.shot = shot.index;
    }
    keys.push(key);
    track.cameraKeys.push(key);
  }
  const cues: MachinimaCue[] = [];
  for (const cue of copy(clip.cues)) {
    if (locked(track, cue)) { left++; continue; }
    cue.t = Math.min(end, clean(from + cue.t));
    cues.push(cue);
  }
  addActors(track, clip, keys, cues);
  if (cues.length) track.cues = [...(track.cues ?? []), ...cues].sort((a, b) => a.t - b.t);
  if (keys.length) fitShots(track);
  items.keys = keys.map((key) => track.cameraKeys.indexOf(key));
  items.cues = cues.map((cue) => track.cues!.indexOf(cue));
  return { items, left };
}
