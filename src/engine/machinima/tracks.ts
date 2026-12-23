import type {
  ActorTrack, CameraFocusOwner, CameraShot, CameraTrack, Clip, ClipTrack, MachinimaSequence, SequenceTrack, TagAim, TrackKind,
} from "@engine/machinima/MachinimaSequence";

/**
 * The tracks of a sequence: finding, adding, ordering and removing them, and
 * the names of its actors. Anything can call a named actor track `@name`, so
 * giving the part to another object is one change.
 *
 * @file tracks.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

type TracksOf = Pick<MachinimaSequence, 'tracks'>;

/** A new id for a track, shot, key or clip. */
export function newId(): string {
  return Math.random().toString(36).slice(2, 10).padEnd(8, '0');
}

export function cameraTrack(sequence: TracksOf | null | undefined): CameraTrack | undefined {
  return sequence?.tracks.find((t): t is CameraTrack => t.kind === 'camera');
}

/** Every track but the camera's. */
export function clipTracks(sequence: TracksOf | null | undefined): ClipTrack[] {
  return (sequence?.tracks ?? []).filter((t): t is ClipTrack => t.kind !== 'camera');
}

export function findTrack(sequence: TracksOf | null | undefined, id: string | null | undefined): SequenceTrack | undefined {
  return sequence?.tracks.find((t) => t.id === id);
}

export interface ClipPlace { track: ClipTrack; clip: Clip }

export function findClip(sequence: TracksOf | null | undefined, id: string | null | undefined): ClipPlace | undefined {
  for (const track of clipTracks(sequence)) {
    const clip = (track.clips as Clip[]).find((c) => c.id === id);
    if (clip) return { track, clip };
  }
  return undefined;
}

export function sortClips(track: ClipTrack): void {
  (track.clips as Clip[]).sort((a, b) => a.t - b.t);
}

const KIND_NAMES: Record<Exclude<TrackKind, 'actor'>, string> = { overlay: 'Overlay', effects: 'Effects', camera: 'Camera', sound: 'Sound' };

/** What a track is called: its own name, or its kind, numbered when there are several (an actor's is its tag): layers from the bottom up, sound from the top down. */
export function trackLabel(sequence: TracksOf | null | undefined, track: SequenceTrack): string {
  if (track.name) return track.name;
  if (track.kind === 'actor') return track.tag;
  const same = (sequence?.tracks ?? []).filter((t) => t.kind === track.kind);
  const at = same.indexOf(track);
  return same.length > 1 ? `${KIND_NAMES[track.kind]} ${track.kind === 'sound' ? at + 1 : same.length - at}` : KIND_NAMES[track.kind];
}

/** Keep the clips that last the whole sequence as long as its shots. */
export function coverWhole(sequence: TracksOf): void {
  const end = Math.round((cameraTrack(sequence)?.shots ?? []).reduce((sum, shot) => sum + shot.length, 0) * 1e6) / 1e6;
  for (const track of clipTracks(sequence)) {
    if (track.kind === 'actor') continue;
    for (const clip of track.clips) {
      if (!clip.whole) continue;
      clip.t = 0;
      if (end > 0) clip.length = end;
    }
  }
}

// --- tidying --------------------------------------------------------------------

/**
 * Put a sequence in order: an id for everything that has none (or shares
 * one), one camera track, and keys and clips in time order.
 */
export function fitSequence(sequence: MachinimaSequence): void {
  const used = new Set<string>();
  const identify = (thing: { id?: string }) => {
    if (typeof thing.id !== 'string' || !thing.id || used.has(thing.id)) thing.id = newId();
    used.add(thing.id);
  };
  if (!cameraTrack(sequence)) {
    // Between what is laid over the picture and who is in it.
    const after = sequence.tracks.findIndex((t) => t.kind === 'actor' || t.kind === 'sound');
    sequence.tracks.splice(after < 0 ? sequence.tracks.length : after, 0, { id: '', kind: 'camera', shots: [] });
  }
  for (const track of sequence.tracks) {
    identify(track);
    if (track.name !== undefined) track.name = track.name.trim();
    if (track.kind === 'camera') {
      for (const shot of track.shots) {
        identify(shot);
        shot.keys ??= [];
        shot.keys.forEach(identify);
        shot.keys.sort((a, b) => a.t - b.t);
      }
    } else {
      if (track.kind === 'actor') track.tag = track.tag.trim();
      (track.clips as Clip[]).forEach(identify);
      sortClips(track);
    }
  }
  coverWhole(sequence);
}

// --- adding and ordering ----------------------------------------------------------

/** Where a new track of a kind goes: overlays on top (under a watermark), then effects, the camera, actors, and sound at the bottom. */
function placeFor(sequence: TracksOf, kind: ClipTrack['kind']): number {
  if (kind === 'overlay') {
    // Under a watermark, which stays on top.
    const [top] = sequence.tracks;
    return top?.kind === 'overlay' && top.clips.some((clip) => clip.type === 'image' && clip.whole) ? 1 : 0;
  }
  if (kind === 'sound') return sequence.tracks.length;
  if (kind === 'actor') {
    let at = sequence.tracks.length;
    while (at > 0 && sequence.tracks[at - 1].kind === 'sound') at--;
    return at;
  }
  const camera = sequence.tracks.findIndex((t) => t.kind === 'camera');
  const effects = sequence.tracks.findIndex((t) => t.kind === 'effects');
  return effects >= 0 ? effects : camera < 0 ? sequence.tracks.length : camera;
}

/** Add an empty track: a new layer goes above the others of its kind, a sound track below. Sound keeps its times when the shots change. */
export function addLayerTrack(sequence: MachinimaSequence, kind: 'overlay' | 'effects' | 'sound'): ClipTrack {
  const track = { id: newId(), kind, ...(kind === 'sound' ? { follow: false } : {}), clips: [] } as ClipTrack;
  sequence.tracks.splice(placeFor(sequence, kind), 0, track);
  return track;
}

/** Add a track for an object, with a name for the part or without. */
export function addActor(sequence: MachinimaSequence, tag: string, name?: string): ActorTrack {
  if (isActorRef(tag)) throw new Error('Pick an object in the area, not another actor');
  const track: ActorTrack = { id: newId(), kind: 'actor', tag: tag.trim() || 'pc', clips: [] };
  if (name !== undefined) {
    const problem = actorNameProblem(sequence, name);
    if (problem) throw new Error(problem);
    track.name = cleanName(name);
  }
  sequence.tracks.splice(placeFor(sequence, 'actor'), 0, track);
  return track;
}

/** Put a track at `index` in the order. */
export function moveTrack(sequence: MachinimaSequence, id: string, index: number): void {
  const from = sequence.tracks.findIndex((t) => t.id === id);
  if (from < 0) return;
  const [track] = sequence.tracks.splice(from, 1);
  sequence.tracks.splice(Math.max(0, Math.min(sequence.tracks.length, index)), 0, track);
}

/** Delete a track and its clips (never the camera's). What called an actor by name uses its tag again. */
export function removeTrack(sequence: MachinimaSequence, id: string): void {
  const track = findTrack(sequence, id);
  if (!track || track.kind === 'camera') return;
  if (track.kind === 'actor' && track.name) mapTags(sequence, actorKey(`@${track.name}`), track.tag);
  sequence.tracks = sequence.tracks.filter((t) => t !== track);
}

/** Change a track's switches, leaving out those that are off. */
export function setTrack(track: SequenceTrack, patch: { muted?: boolean; locked?: boolean; follow?: boolean }): void {
  for (const field of ['muted', 'locked'] as const) {
    if (patch[field] === undefined) continue;
    if (patch[field]) track[field] = true; else delete track[field];
  }
  if (patch.follow !== undefined) { if (patch.follow) delete track.follow; else track.follow = false; }
}

// --- actors -----------------------------------------------------------------------

/** One spelling for each tag: case never matters, and blank or `player` means the controlled character. */
export function actorKey(tag: string | null | undefined): string {
  const key = (tag ?? '').trim().toLowerCase();
  return key === '' || key === 'player' ? 'pc' : key;
}

/** Is this tag an actor's name (`@guard`) instead of an object's own tag. */
export function isActorRef(tag: string | null | undefined): boolean {
  return (tag ?? '').trim().startsWith('@');
}

function actorTracks(sequence: TracksOf | null | undefined): ActorTrack[] {
  return (sequence?.tracks ?? []).filter((t): t is ActorTrack => t.kind === 'actor');
}

/** The actor track an `@name` stands for. */
export function findActor(sequence: TracksOf | null | undefined, ref: string | null | undefined): ActorTrack | undefined {
  if (!isActorRef(ref)) return undefined;
  const key = actorKey(ref);
  return actorTracks(sequence).find((t) => t.name && actorKey(`@${t.name}`) === key);
}

/** The track of an object, by its tag or `@name`. */
export function actorFor(sequence: TracksOf | null | undefined, tag: string): ActorTrack | undefined {
  return findActor(sequence, tag) ?? actorTracks(sequence).find((t) => actorKey(t.tag) === actorKey(tag));
}

/** How other clips and keys call an actor: `@name`, or its tag when it has none. */
export function actorRef(track: ActorTrack): string {
  return track.name ? `@${track.name}` : track.tag;
}

type Named = { [field: string]: unknown };
const TAG_FIELDS = ['target', 'toward', 'listener'] as const;

/** The `@names` a clip uses that no actor track has. */
export function unknownActors(clip: Clip, sequence: TracksOf | null | undefined): string[] {
  return TAG_FIELDS.map((field) => (clip as unknown as Named)[field])
    .filter((v): v is string => typeof v === 'string' && isActorRef(v) && !findActor(sequence, v));
}

/** The `@names` a shot uses. */
export function shotActors(shot: Pick<CameraShot, 'keys' | 'aim' | 'focus'>): string[] {
  return [shot.aim?.tag, shot.focus?.tag, ...shot.keys.flatMap((key) => [(key.look as Partial<TagAim>).tag, key.focus?.tag])]
    .filter((tag): tag is string => isActorRef(tag));
}

/** Everything that names `from` (an actorKey) names `to` instead. */
function mapTags(sequence: MachinimaSequence, from: string, to: string): void {
  const swap = (tag: string) => (actorKey(tag) === from ? to : tag);
  const focus = (owner: CameraFocusOwner) => { if (owner.focus?.tag !== undefined) owner.focus.tag = swap(owner.focus.tag); };
  focus(sequence);
  for (const shot of cameraTrack(sequence)?.shots ?? []) {
    focus(shot);
    if (shot.aim) shot.aim.tag = swap(shot.aim.tag);
    for (const key of shot.keys) {
      focus(key);
      const look = key.look as Partial<TagAim>;
      if (typeof look.tag === 'string') look.tag = swap(look.tag);
    }
  }
  for (const track of actorTracks(sequence)) {
    for (const clip of track.clips) {
      const c = clip as unknown as Named;
      // Blank here means not filled in yet.
      for (const field of TAG_FIELDS) if (typeof c[field] === 'string' && (c[field] as string).trim()) c[field] = swap(c[field] as string);
    }
  }
}

const cleanName = (name: string) => name.trim().replace(/^@+/, '').trim();

/** Why an actor cannot have this name, or null when it can. `except` is the one being renamed. */
export function actorNameProblem(sequence: TracksOf | null | undefined, name: string, except?: ActorTrack): string | null {
  const clean = cleanName(name);
  if (!clean) return 'An actor needs a name';
  const taken = findActor(sequence, `@${clean}`);
  return taken && taken !== except ? `There is already an actor called "${taken.name}"` : null;
}

/** `base`, or `base 2`, `base 3`... when that name is taken. */
export function freeActorName(sequence: TracksOf | null | undefined, base: string): string {
  const clean = cleanName(base) || 'Actor';
  if (!findActor(sequence, `@${clean}`)) return clean;
  let n = 2;
  while (findActor(sequence, `@${clean} ${n}`)) n++;
  return `${clean} ${n}`;
}

/** Name a track. For an actor, everything that names the object follows; a blank name goes back to its tag. */
export function nameTrack(sequence: MachinimaSequence, track: SequenceTrack, name: string): void {
  const clean = cleanName(name);
  if (track.kind !== 'actor') {
    if (clean) track.name = clean; else delete track.name;
    return;
  }
  const from = actorKey(actorRef(track));
  if (!clean) {
    delete track.name;
    mapTags(sequence, from, track.tag);
    return;
  }
  const problem = actorNameProblem(sequence, clean, track);
  if (problem) throw new Error(problem);
  track.name = clean;
  mapTags(sequence, from, `@${clean}`);
}

/** Give a part to another object. What names an unnamed actor's object by tag follows. */
export function recastActor(sequence: MachinimaSequence, track: ActorTrack, to: string): void {
  const next = to.trim() || 'pc';
  if (isActorRef(next)) throw new Error('Pick an object in the area, not another actor');
  if (!track.name) mapTags(sequence, actorKey(track.tag), next);
  track.tag = next;
}
