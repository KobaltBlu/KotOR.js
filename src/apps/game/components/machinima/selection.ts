import type { SequenceItems } from "@apps/game/KotOR";

/**
 * What is picked in the machinima studio: shots, keys and clips by id, or
 * one track or transition by its name. Ids outlive edits and undo, so what is picked stays
 * picked wherever it moves to.
 */

export interface Selection extends SequenceItems {
  track?: string;
  /** A transition, by the shot it leads into. */
  transition?: string;
}

export type ItemKind = keyof SequenceItems;

export const NOTHING: Selection = { shots: [], keys: [], clips: [] };

export function pick(kind: ItemKind, ...ids: string[]): Selection {
  return { ...NOTHING, [kind]: ids };
}

export function pickTrack(id: string): Selection {
  return { ...NOTHING, track: id };
}

export function pickTransition(shotId: string): Selection {
  return { ...NOTHING, transition: shotId };
}

export function itemCount(items: SequenceItems): number {
  return items.shots.length + items.keys.length + items.clips.length;
}

/** The one shot, key or clip that is picked, when it is the only thing. */
export function onlyOne(selection: Selection, kind: ItemKind): string | undefined {
  return itemCount(selection) === 1 ? selection[kind][0] : undefined;
}

/** Pick one more, or drop it when it is picked. Shots are not picked together with keys and clips. */
export function toggle(selection: Selection, kind: ItemKind, id: string): Selection {
  const { shots, keys, clips } = selection;
  const items: Selection = kind === 'shots' ? { ...NOTHING, shots } : { shots: [], keys, clips };
  const list = items[kind];
  return { ...items, [kind]: list.includes(id) ? list.filter((other) => other !== id) : [...list, id] };
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, i) => id === b[i]);

/** The selection without what is no longer there; the same object when all of it is. */
export function stillThere(selection: Selection, has: (kind: ItemKind | 'track' | 'transition', id: string) => boolean): Selection {
  const shots = selection.shots.filter((id) => has('shots', id));
  const keys = selection.keys.filter((id) => has('keys', id));
  const clips = selection.clips.filter((id) => has('clips', id));
  const track = selection.track && has('track', selection.track) ? selection.track : undefined;
  const transition = selection.transition && has('transition', selection.transition) ? selection.transition : undefined;
  if (same(shots, selection.shots) && same(keys, selection.keys) && same(clips, selection.clips) && track === selection.track && transition === selection.transition) return selection;
  return { shots, keys, clips, ...(track ? { track } : {}), ...(transition ? { transition } : {}) };
}
