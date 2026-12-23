import { get as idbGet, update as idbUpdate } from "idb-keyval";
import { checkFilter, type PictureFilter } from "@engine/machinima/filters";

/**
 * Filters saved by name, to use in other sequences. Using one copies it, so
 * changing or deleting a saved look leaves the sequences made with it alone.
 *
 * @file savedLooks.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

const STORE_KEY = 'machinima_looks';

export interface SavedLook { name: string; filter: PictureFilter }

const usable = (filter: unknown): boolean => {
  const errors: string[] = [];
  checkFilter(filter, 'filter', errors);
  return !errors.length;
};

/** The saved looks by name, without any this version cannot use. */
export async function savedLooks(): Promise<SavedLook[]> {
  const all = ((await idbGet(STORE_KEY)) as Record<string, PictureFilter> | undefined) ?? {};
  return Object.entries(all).filter(([, filter]) => usable(filter)).map(([name, filter]) => ({ name, filter }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Save a filter under a name, in place of any by that name. */
export function saveLook(name: string, filter: PictureFilter): Promise<void> {
  const copy = JSON.parse(JSON.stringify(filter)) as PictureFilter;
  return idbUpdate<Record<string, PictureFilter>>(STORE_KEY, (all) => ({ ...all, [name.trim()]: copy }));
}

export function deleteLook(name: string): Promise<void> {
  return idbUpdate<Record<string, PictureFilter>>(STORE_KEY, (all) => {
    const { [name]: _gone, ...rest } = all ?? {};
    return rest;
  });
}

/** Give a saved look another name, in place of any by that name. */
export function renameLook(from: string, to: string): Promise<void> {
  return idbUpdate<Record<string, PictureFilter>>(STORE_KEY, (all) => {
    const { [from]: filter, ...rest } = all ?? {};
    return filter ? { ...rest, [to.trim()]: filter } : rest;
  });
}

const sorted = (value: unknown): unknown => (value && typeof value === 'object' && !Array.isArray(value)
  ? Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, sorted(v)]))
  : value);

/** Are two filters set the same. */
export function sameFilter(a: PictureFilter | null | undefined, b: PictureFilter | null | undefined): boolean {
  return JSON.stringify(sorted(a ?? {})) === JSON.stringify(sorted(b ?? {}));
}
