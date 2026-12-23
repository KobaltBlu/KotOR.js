import type { ActorTrack, CameraKey, Clip, ClipTrack, MachinimaSequence, New, TitleClip } from "@engine/machinima/MachinimaSequence";
import { CLIP_KIND, MIN_CLIP_SECONDS, isSpan, isWhole, trimClipStart } from "@engine/machinima/clips";
import {
  actorKey, addActor, addLayerTrack, clipTracks, cameraTrack, findActor, findClip, findTrack, newId, shotActors, sortClips, unknownActors,
} from "@engine/machinima/tracks";
import {
  addShot, findKey, insertShots, isGameShot, isKeyShown, removeKey, removeShot, setShotLength, shotAt, shotClips, shotRanges, sortKeys, type NewShot,
} from "@engine/machinima/sequenceShots";

/**
 * Edits to several things in a sequence at once: moving, deleting, copying
 * and pasting. Clips on locked tracks are left as they are.
 *
 * @file sequenceItems.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** Things in a sequence, by id. */
export interface SequenceItems { shots: string[]; keys: string[]; clips: string[] }

export const noItems = (): SequenceItems => ({ shots: [], keys: [], clips: [] });

/** The track a copied clip was on, to find or make one like it. */
export interface TrackHome { id: string; kind: ClipTrack['kind']; name?: string; tag?: string }
export interface CopiedClip { home: TrackHome; clip: Clip }

/** Something copied. Times are from the first item. */
export interface Clipboard {
  /** Their clips are timed from the start of the shot. */
  shots: Array<{ shot: NewShot; clips: CopiedClip[] }>;
  keys: CameraKey[];
  clips: CopiedClip[];
  /** The actors these name, for a sequence that has no such part. */
  actors: Array<{ name: string; tag: string }>;
}

/** How near two keys of a shot can be. */
const KEY_GAP = 0.05;

function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
const clean = (n: number): number => Math.round(n * 1e6) / 1e6;
const endOf = (clip: Clip): number => clip.t + (isSpan(clip) ? clip.length : 0);
const home = (track: ClipTrack): TrackHome => ({
  id: track.id, kind: track.kind, ...(track.name ? { name: track.name } : {}), ...(track.kind === 'actor' ? { tag: track.tag } : {}),
});

/** The shot to paste after at time `t`: at the cut nearest to it (-1 for the start of the sequence). */
export function pasteAfter(sequence: MachinimaSequence, t: number): number {
  const shot = shotAt(shotRanges(sequence), t);
  if (!shot) return -1;
  return t < (shot.start + shot.end) / 2 ? shot.index - 1 : shot.index;
}

/** Where the last shot ends, or Infinity until there is one. */
export function filmEnd(sequence: MachinimaSequence): number {
  const shots = shotRanges(sequence);
  return shots.length ? shots[shots.length - 1].end : Infinity;
}

/** How far the keys and clips can move together, in seconds: keys stay in their shots and between the others there. */
export function moveLimits(sequence: MachinimaSequence, items: SequenceItems): { min: number; max: number } {
  let min = -Infinity, max = Infinity;
  const end = filmEnd(sequence);
  for (const id of items.clips) {
    const place = findClip(sequence, id);
    if (!place || place.track.locked || isWhole(place.clip)) continue;
    min = Math.max(min, -place.clip.t);
    max = Math.min(max, Math.max(0, end - endOf(place.clip)));
  }
  const moving = new Set(items.keys);
  for (const id of items.keys) {
    const place = findKey(sequence, id);
    if (!place) continue;
    const { keys, length } = place.range.shot;
    let from = 0, to = length;
    keys.forEach((other, i) => {
      if (moving.has(other.id)) return;
      if (i < place.index) from = Math.max(from, other.t + KEY_GAP); else to = Math.min(to, other.t - KEY_GAP);
    });
    min = Math.max(min, Math.min(0, from - place.key.t));
    max = Math.min(max, Math.max(0, to - place.key.t));
  }
  return { min, max };
}

/** Move keys and clips by `by` seconds, as far as they can go. What lasts the whole sequence stays. Returns how far that was. */
export function moveItems(sequence: MachinimaSequence, items: SequenceItems, by: number): number {
  const { min, max } = moveLimits(sequence, items);
  const step = Math.max(min, Math.min(max, by));
  for (const id of items.keys) {
    const place = findKey(sequence, id);
    if (place) place.key.t = clean(place.key.t + step);
  }
  for (const id of items.clips) {
    const place = findClip(sequence, id);
    if (place && !place.track.locked && !isWhole(place.clip)) place.clip.t = clean(place.clip.t + step);
  }
  for (const shot of cameraTrack(sequence)?.shots ?? []) sortKeys(shot);
  clipTracks(sequence).forEach(sortClips);
  return step;
}

/** Put clips on another track of their kind. Returns how many went. */
export function moveToTrack(sequence: MachinimaSequence, clips: readonly string[], trackId: string): number {
  const to = findTrack(sequence, trackId);
  if (!to || to.kind === 'camera' || to.locked) return 0;
  let moved = 0;
  for (const id of clips) {
    const place = findClip(sequence, id);
    if (!place || place.track === to || place.track.locked || place.track.kind !== to.kind) continue;
    place.track.clips.splice((place.track.clips as Clip[]).indexOf(place.clip), 1);
    (to.clips as Clip[]).push(place.clip);
    moved++;
  }
  sortClips(to);
  return moved;
}

/** Can the clip be split at `t`: both halves would be long enough. */
export function canSplitClip(clip: Clip, t: number): boolean {
  return isSpan(clip) && t - clip.t >= MIN_CLIP_SECONDS - 1e-6 && clip.t + clip.length - t >= MIN_CLIP_SECONDS - 1e-6;
}

/** Split a clip at `t` in two that follow on from each other. The fades and the ways in and out stay at the outer ends. Returns the second, or null when it is too close to an end. */
export function splitClip(sequence: MachinimaSequence, id: string, t: number): Clip | null {
  const place = findClip(sequence, id);
  if (!place || place.track.locked || !isSpan(place.clip) || !canSplitClip(place.clip, t)) return null;
  const { clip, track } = place;
  const second = { ...copy(clip), id: newId() } as typeof clip;
  delete clip.whole;
  trimClipStart(second, t);
  clip.length = clean(second.t - clip.t);
  delete clip.fadeOut;
  delete second.fadeIn;
  delete (clip as Partial<TitleClip>).moveOut;
  delete (second as Partial<TitleClip>).moveIn;
  if (clip.fadeIn && clip.fadeIn > clip.length) clip.fadeIn = clip.length;
  if (second.fadeOut && second.fadeOut > second.length) second.fadeOut = second.length;
  (track.clips as Clip[]).push(second);
  sortClips(track);
  return second;
}

export interface Removed { shots: number; keys: number; clips: number; /** Clips that stayed because their track is locked. */ kept: number }

function count(sequence: MachinimaSequence): { shots: number; clips: number } {
  return { shots: cameraTrack(sequence)?.shots.length ?? 0, clips: clipTracks(sequence).reduce((n, track) => n + track.clips.length, 0) };
}

/** Delete things. A shot takes the clips during it with it, and a shot left with no keys goes too. */
export function removeItems(sequence: MachinimaSequence, items: SequenceItems): Removed {
  const before = count(sequence);
  let kept = 0;
  for (const id of items.clips) {
    const place = findClip(sequence, id);
    if (!place) continue;
    if (place.track.locked) { kept++; continue; }
    place.track.clips.splice((place.track.clips as Clip[]).indexOf(place.clip), 1);
  }
  for (const id of items.shots) removeShot(sequence, id);
  let keys = 0;
  for (const id of items.keys) if (findKey(sequence, id)) { removeKey(sequence, id); keys++; }
  const after = count(sequence);
  return { shots: before.shots - after.shots, keys, clips: before.clips - after.clips, kept };
}

/** Copy things, to paste here or in another sequence. Of a shot that is only the camera, as `duplicateShot` has it. */
export function copyItems(sequence: MachinimaSequence, items: SequenceItems): Clipboard {
  const keys = items.keys.map((id) => findKey(sequence, id)).filter((p) => !!p).sort((a, b) => a.t - b.t);
  const clips = items.clips.map((id) => findClip(sequence, id)).filter((p) => !!p).sort((a, b) => a.clip.t - b.clip.t);
  const from = Math.min(...keys.map((k) => k.t), ...clips.map((c) => c.clip.t));
  const ranges = shotRanges(sequence);
  const shots = ranges.filter((s) => items.shots.includes(s.id)).map((s) => {
    const shot = copy(s.shot) as NewShot;
    // A transition comes along only with the shot it comes from.
    if (!items.shots.includes(ranges[s.index - 1]?.id)) delete shot.transition;
    return { shot, clips: [] as CopiedClip[] };
  });
  const board: Clipboard = {
    shots,
    keys: keys.map(({ key, t }) => ({ ...copy(key), t: clean(t - from) })),
    clips: clips.map(({ track, clip }) => ({ home: home(track), clip: { ...copy(clip), t: clean(clip.t - from) } })),
    actors: [],
  };
  addNamed(sequence, board);
  return board;
}

/** Note the actors that what was copied names. */
function addNamed(sequence: MachinimaSequence, board: Clipboard): void {
  const clips = [...board.clips, ...board.shots.flatMap((s) => s.clips)];
  const names = [
    ...shotActors({ keys: board.keys }), ...board.shots.flatMap(({ shot }) => shotActors(shot as { keys: CameraKey[] })),
    ...clips.flatMap(({ clip }) => unknownActors(clip, { tracks: [] })),
  ];
  for (const name of names) {
    const actor = findActor(sequence, name);
    if (actor && !board.actors.some((a) => actorKey(a.name) === actorKey(actor.name))) board.actors.push({ name: actor.name!, tag: actor.tag });
  }
}

/** Copy things and delete them. A shot takes the clips during it along; what is on a locked track stays. */
export function cutItems(sequence: MachinimaSequence, items: SequenceItems): { board: Clipboard; gone: Removed } {
  const board = copyItems(sequence, { ...items, clips: items.clips.filter((id) => !findClip(sequence, id)?.track.locked) });
  const ranges = shotRanges(sequence).filter((s) => items.shots.includes(s.id));
  const during: string[] = [];
  ranges.forEach((range, i) => {
    const clips = shotClips(sequence, range.id);
    board.shots[i].clips = clips.map(({ track, clip }) => ({ home: home(track), clip: { ...copy(clip), t: clean(clip.t - range.start) } }));
    during.push(...clips.map(({ clip }) => clip.id));
  });
  addNamed(sequence, board);
  return { board, gone: removeItems(sequence, { ...items, clips: [...items.clips, ...during] }) };
}

/** Give the sequence the parts that pasted things name. */
function addParts(sequence: MachinimaSequence, board: Clipboard): void {
  for (const { name, tag } of board.actors) if (!findActor(sequence, `@${name}`)) addActor(sequence, tag, name);
}

/** The track for a pasted clip: the one it came from, one like it, or a new one. Null when that is locked. */
function trackFor(sequence: MachinimaSequence, { kind, id, name, tag }: TrackHome): ClipTrack | null {
  const same = clipTracks(sequence).filter((t) => t.kind === kind);
  let track = same.find((t) => t.id === id);
  if (kind === 'actor') {
    const actors = same as ActorTrack[];
    track ??= name ? findActor(sequence, `@${name}`) : actors.find((t) => actorKey(t.tag) === actorKey(tag));
    track ??= addActor(sequence, tag ?? 'pc', name);
  } else {
    track ??= same.find((t) => t.name === name && !t.locked) ?? same.find((t) => !t.locked);
    if (!track) {
      track = addLayerTrack(sequence, kind);
      if (name) track.name = name;
    }
  }
  return track.locked ? null : track;
}

function pasteClips(sequence: MachinimaSequence, clips: readonly CopiedClip[], at: number, end: number, onto?: ClipTrack): { ids: string[]; left: number } {
  const ids: string[] = [];
  let left = 0;
  for (const { home: from, clip } of clips) {
    const track = onto && CLIP_KIND[clip.type] === onto.kind && !onto.locked ? onto : trackFor(sequence, from);
    if (!track) { left++; continue; }
    const added = { ...copy(clip), id: newId(), t: Math.min(end, clean(at + clip.t)) } as Clip;
    if (isSpan(added)) delete added.whole;
    (track.clips as Clip[]).push(added);
    sortClips(track);
    ids.push(added.id);
  }
  return { ids, left };
}

/**
 * Paste a copy: its shots after shot `after`, and its keys and clips from `at`
 * on (sooner when they would run past the end). A key takes the place of one
 * already at its time. Clips go back to the track they came from, or on track
 * `onto` when they were all on one. Returns what was added, and how many did
 * not fit: keys past the end of the shot at `at`, and clips for locked tracks.
 */
export function pasteItems(sequence: MachinimaSequence, board: Clipboard, at: number, after: number = Infinity, onto?: string): { items: SequenceItems; left: number } {
  const items = noItems();
  addParts(sequence, board);
  if (board.shots.length) {
    const added = insertShots(sequence, after, board.shots.map((s) => copy(s.shot)));
    const ranges = shotRanges(sequence);
    let left = 0;
    added.forEach((shot, i) => { left += pasteClips(sequence, board.shots[i].clips, ranges.find((r) => r.id === shot.id)!.start, Infinity).left; });
    items.shots = added.map((s) => s.id);
    return { items, left };
  }
  const end = filmEnd(sequence);
  const last = Math.max(0, ...board.clips.map(({ clip }) => endOf(clip)));
  const from = Math.round(Math.max(0, Math.min(at, end - last)) * 1000) / 1000;
  let left = 0;
  if (board.keys.length) {
    const keys: Array<New<CameraKey>> = copy(board.keys);
    let range = shotAt(shotRanges(sequence), from);
    // In a sequence with no shots they make the first one, from its start.
    const first = !range;
    if (!range) {
      const shot = addShot(sequence, keys.shift()!);
      items.keys.push(shot.keys[0].id);
      setShotLength(sequence, shot.id, Math.max(shot.length, ...keys.map((k) => k.t)));
      range = shotRanges(sequence)[0];
    }
    const { shot, start } = range;
    for (const key of keys) {
      const t = clean((first ? 0 : from) + key.t - start);
      const added = { ...key, id: newId(), t } as CameraKey;
      if (isGameShot(shot) || !isKeyShown(shot, added)) { left++; continue; }
      const there = shot.keys.findIndex((k) => !items.keys.includes(k.id) && Math.abs(k.t - t) < KEY_GAP - 1e-6);
      if (there >= 0) shot.keys.splice(there, 1);
      shot.keys.push(added);
      sortKeys(shot);
      items.keys.push(added.id);
    }
  }
  const target = findTrack(sequence, onto);
  const oneTrack = new Set(board.clips.map((c) => c.home.id)).size === 1;
  const clips = pasteClips(sequence, board.clips, from, end, oneTrack && target && target.kind !== 'camera' ? target : undefined);
  items.clips = clips.ids;
  return { items, left: left + clips.left };
}
