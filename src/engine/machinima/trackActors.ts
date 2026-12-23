import type { MachinimaActor, MachinimaCue, MachinimaTrack } from "@engine/machinima/MachinimaTrack";
import { actorKey, cueLaneId, cueLanes } from "@engine/machinima/cueLanes";

/**
 * A track's cast: names for the objects its cues use. Cues and camera keys
 * write a cast member as `@name`, so giving the part to another object is one
 * change. Also the settings of the timeline's lanes (muted, locked, order).
 *
 * @file trackActors.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

type ActorsOf = Pick<MachinimaTrack, 'actors'>;

/** Is this tag a cast member's name (`@guard`) instead of an object's own tag. */
export function isActorRef(tag: string | null | undefined): boolean {
  return (tag ?? '').trim().startsWith('@');
}

/** The cast member an `@name` stands for. */
export function findActor(track: ActorsOf | null | undefined, ref: string | null | undefined): MachinimaActor | undefined {
  if (!isActorRef(ref)) return undefined;
  const key = actorKey(ref);
  return track?.actors?.find((a) => actorKey(`@${a.name}`) === key);
}

/** Visit every place the track names an object, and replace it with what `visit` returns. */
function mapTags(track: MachinimaTrack, visit: (tag: string) => string): void {
  for (const cue of track.cues ?? []) {
    const c = cue as unknown as Record<string, unknown>;
    if (typeof c.tag === 'string') c.tag = visit(c.tag);
    // Blank here means not filled in yet; a blank `tag` means the controlled character.
    for (const field of ['target', 'toward', 'listener']) {
      const value = c[field];
      if (typeof value === 'string' && value.trim()) c[field] = visit(value);
    }
    if (cue.type === 'focus' && cue.focus?.tag !== undefined) cue.focus.tag = visit(cue.focus.tag);
  }
  if (track.focus?.tag !== undefined) track.focus.tag = visit(track.focus.tag);
  for (const key of track.cameraKeys) {
    const look = key.look as { tag?: string };
    if (typeof look.tag === 'string') look.tag = visit(look.tag);
  }
}

/** The `@names` a cue uses that are not in the cast. */
export function unknownActors(cue: MachinimaCue, track: ActorsOf | null | undefined): string[] {
  const c = cue as unknown as Record<string, unknown>;
  return [...['tag', 'target', 'toward', 'listener'].map((field) => c[field]), cue.type === 'focus' ? cue.focus?.tag : undefined]
    .filter((v): v is string => typeof v === 'string' && isActorRef(v) && !findActor(track, v));
}

/** Everything that names `from` names `to` instead, and its lane keeps its settings and place. */
export function retag(track: MachinimaTrack, from: string, to: string): void {
  const key = actorKey(from);
  if (key === actorKey(to)) return;
  mapTags(track, (tag) => (actorKey(tag) === key ? to : tag));
  if (!track.lanes) return;
  const fromId = `actor:${key}`, toId = `actor:${actorKey(to)}`;
  if (track.lanes.some((l) => l.id === toId)) track.lanes = track.lanes.filter((l) => l.id !== fromId);
  else for (const lane of track.lanes) if (lane.id === fromId) lane.id = toId;
}

const cleanName = (name: string) => name.trim().replace(/^@+/, '').trim();

/** Why a cast member cannot have this name, or null when it can. `except` is the member being renamed. */
export function actorNameProblem(track: ActorsOf | null | undefined, name: string, except?: MachinimaActor): string | null {
  const clean = cleanName(name);
  if (!clean) return 'An actor needs a name';
  const taken = findActor(track, `@${clean}`);
  return taken && taken !== except ? `"${taken.name}" is already in the cast` : null;
}

/** `base`, or `base 2`, `base 3`... when that name is taken. */
export function freeActorName(track: ActorsOf | null | undefined, base: string): string {
  const clean = cleanName(base) || 'Actor';
  if (!findActor(track, `@${clean}`)) return clean;
  let n = 2;
  while (findActor(track, `@${clean} ${n}`)) n++;
  return `${clean} ${n}`;
}

/** Add a cast member played by the object `tag`. Returns the `@name` cues use for it. */
export function addActor(track: MachinimaTrack, name: string, tag: string): string {
  const problem = actorNameProblem(track, name);
  if (problem) throw new Error(problem);
  const clean = cleanName(name);
  (track.actors ??= []).push({ name: clean, tag: tag.trim() || 'pc' });
  return `@${clean}`;
}

/**
 * Name whoever `tag` is: a cast member is renamed, and an object used by its
 * own tag joins the cast. Everything that named it follows. Returns its `@name`.
 */
export function nameActor(track: MachinimaTrack, tag: string, name: string): string {
  const actor = findActor(track, tag);
  const problem = actorNameProblem(track, name, actor);
  if (problem) throw new Error(problem);
  const ref = `@${cleanName(name)}`;
  if (actor) actor.name = cleanName(name); else addActor(track, name, tag);
  // A change of capitals only is the same key, so write the new spelling everywhere too.
  if (actorKey(tag) === actorKey(ref)) mapTags(track, (t) => (actorKey(t) === actorKey(ref) ? ref : t));
  else retag(track, tag, ref);
  return ref;
}

/** Give a part to another object: a cast member's one tag, or every use of a plain tag. Returns the tag its cues use now. */
export function recastActor(track: MachinimaTrack, tag: string, to: string): string {
  const actor = findActor(track, tag);
  const next = to.trim() || 'pc';
  if (isActorRef(next)) throw new Error('Pick an object in the area, not another cast member');
  if (actor) { actor.tag = next; return `@${actor.name}`; }
  retag(track, tag, next);
  return next;
}

/** Take a member out of the cast. What named it names its object by tag again. */
export function removeActor(track: MachinimaTrack, ref: string): void {
  const actor = findActor(track, ref);
  if (!actor) return;
  track.actors = track.actors!.filter((a) => a !== actor);
  if (!track.actors.length) delete track.actors;
  retag(track, ref, actor.tag);
}

// --- lanes --------------------------------------------------------------------

type LanesOf = Pick<MachinimaTrack, 'lanes'>;

export function isLaneMuted(track: LanesOf | null | undefined, id: string): boolean {
  return !!track?.lanes?.find((l) => l.id === id)?.muted;
}

export function isLaneLocked(track: LanesOf | null | undefined, id: string): boolean {
  return !!track?.lanes?.find((l) => l.id === id)?.locked;
}

/** Is the cue on a lane that is switched off, so takes and previews skip it. */
export function isCueMuted(track: LanesOf | null | undefined, cue: MachinimaCue): boolean {
  return isLaneMuted(track, cueLaneId(cue));
}

/** Mute or lock a lane, or undo that. */
export function setLane(track: MachinimaTrack, id: string, patch: { muted?: boolean; locked?: boolean }): void {
  const lanes = (track.lanes ??= []);
  let lane = lanes.find((l) => l.id === id);
  if (!lane) { lane = { id }; lanes.push(lane); }
  for (const field of ['muted', 'locked'] as const) {
    if (patch[field] === undefined) continue;
    if (patch[field]) lane[field] = true; else delete lane[field];
  }
}

/** Put a lane at `index` among the lanes shown, and keep that order. */
export function moveLane(track: MachinimaTrack, id: string, index: number): void {
  const ids = cueLanes(track.cues, track).map((l) => l.id);
  const from = ids.indexOf(id);
  const to = Math.max(0, Math.min(ids.length - 1, index));
  if (from < 0 || from === to) return;
  ids.splice(to, 0, ...ids.splice(from, 1));
  const old = track.lanes ?? [];
  track.lanes = ids.map((laneId) => old.find((l) => l.id === laneId) ?? { id: laneId });
}
