import type { MachinimaCue, MachinimaCueType, MachinimaTrack } from "@engine/machinima/MachinimaTrack";

/**
 * Sorts a track's flat cue list into the lanes the timeline shows: one for
 * each actor, and one each for the camera's aim and focus, the picture and the scene. Lanes
 * are worked out from the cues and the cast; the track only keeps what was
 * changed on them (muted, locked, moved).
 *
 * @file cueLanes.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export type CueLaneKind = 'look' | 'picture' | 'scene' | 'actor';

export interface CueLane {
  /** The same from one edit to the next: the kind, or `actor:` and the tag. */
  id: string;
  kind: CueLaneKind;
  /** The actor's tag as its first cue spells it (`pc` for the controlled character, `@name` for a cast member). */
  tag?: string;
  /** Indices into the track's cues, in time order. */
  cues: number[];
  /** Takes and previews skip its cues. */
  muted: boolean;
  /** Its cues cannot be changed in the studio. */
  locked: boolean;
}

const LANE_OF: Record<MachinimaCueType, CueLaneKind> = {
  walkTo: 'actor', move: 'actor', anim: 'actor', flourish: 'actor', face: 'actor', cast: 'actor', attack: 'actor', use: 'actor',
  timeScale: 'picture', fade: 'picture', letterbox: 'picture', filter: 'picture',
  lookAtTag: 'look', focus: 'look',
  script: 'scene', conversation: 'scene',
};

/** The cue types that go on a kind of lane. */
export function cueTypesOn(kind: CueLaneKind): MachinimaCueType[] {
  return (Object.keys(LANE_OF) as MachinimaCueType[]).filter((type) => LANE_OF[type] === kind);
}

/** One spelling for each tag: case never matters, and blank or `player` means the controlled character. */
export function actorKey(tag: string | null | undefined): string {
  const key = (tag ?? '').trim().toLowerCase();
  return key === '' || key === 'player' ? 'pc' : key;
}

const KIND_ORDER: readonly CueLaneKind[] = ['look', 'actor', 'picture', 'scene'];

/** The character first, then the party, then everyone else. */
function actorRank(key: string): number {
  if (key === 'pc') return 0;
  return /^party\d$/.test(key) ? 1 : 2;
}

/** The id of the lane a cue is on. */
export function cueLaneId(cue: { type: MachinimaCueType; tag?: string | null }): string {
  const kind = LANE_OF[cue.type];
  return kind === 'actor' ? `actor:${actorKey(cue.tag)}` : kind;
}

/**
 * The lanes to show: those with cues, and one for each cast member even with
 * none. Their order never depends on cue times, so a drag does not shuffle
 * them. Lanes the user moved keep that order, and any others go next to the
 * lane they would otherwise follow.
 */
export function cueLanes(cues: readonly MachinimaCue[] | undefined, track?: Pick<MachinimaTrack, 'actors' | 'lanes'> | null): CueLane[] {
  const lanes = new Map<string, CueLane>();
  const make = (id: string, kind: CueLaneKind, tag?: string): CueLane => {
    const set = track?.lanes?.find((l) => l.id === id);
    const lane: CueLane = { id, kind, cues: [], muted: !!set?.muted, locked: !!set?.locked };
    if (tag !== undefined) lane.tag = tag;
    lanes.set(id, lane);
    return lane;
  };
  for (const actor of track?.actors ?? []) make(`actor:${actorKey(`@${actor.name}`)}`, 'actor', `@${actor.name}`);
  (cues ?? []).forEach((cue, i) => {
    const kind = LANE_OF[cue.type];
    if (!kind) return;
    const id = cueLaneId(cue as { type: MachinimaCueType; tag?: string });
    const tag = kind !== 'actor' ? undefined : id === 'actor:pc' ? 'pc' : (cue as { tag: string }).tag.trim();
    (lanes.get(id) ?? make(id, kind, tag)).cues.push(i);
  });
  const natural = [...lanes.values()].sort((a, b) => {
    const byKind = KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind);
    if (byKind || a.kind !== 'actor') return byKind;
    const ka = actorKey(a.tag), kb = actorKey(b.tag);
    return actorRank(ka) - actorRank(kb) || ka.localeCompare(kb, undefined, { numeric: true });
  });
  const out: CueLane[] = [];
  for (const { id } of track?.lanes ?? []) {
    const lane = lanes.get(id);
    if (lane && !out.includes(lane)) out.push(lane);
  }
  natural.forEach((lane, i) => {
    if (!out.includes(lane)) out.splice(i ? out.indexOf(natural[i - 1]) + 1 : 0, 0, lane);
  });
  return out;
}

/**
 * Which row of its lane each item goes on, so that none covers another: the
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

/** Add a copy of cue `index` at `t`, keeping the cues in time order. Returns the copy's index. */
export function duplicateCue(cues: MachinimaCue[], index: number, t: number): number {
  const copy = JSON.parse(JSON.stringify(cues[index])) as MachinimaCue;
  cues.splice(index + 1, 0, copy);
  return retimeCue(cues, index + 1, t);
}

/** Give cue `index` a new time and put the cues back in time order. Returns its new index. */
export function retimeCue(cues: MachinimaCue[], index: number, t: number): number {
  const cue = cues[index];
  if (!cue) return index;
  cue.t = Math.round(Math.max(0, t) * 1000) / 1000;
  cues.sort((a, b) => a.t - b.t);
  return cues.indexOf(cue);
}
