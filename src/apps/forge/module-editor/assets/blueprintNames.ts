/**
 * Display names of the game's blueprints, shared by the blueprint browser
 * and the Assets panel. Reading every blueprint takes a while, so names are
 * read in the background, a type at a time, and kept between sessions (they
 * only change with the game's own files), one record per game and type.
 *
 * @file blueprintNames.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import * as KotOR from "@apps/forge/KotOR";

/** How many blueprints are read at once while names are filled in. */
const READS_AT_ONCE = 16;

type Listener = (ext: string) => void;

const names = new Map<string, Map<string, string>>();
const complete = new Set<string>();
const reading = new Map<string, Promise<void>>();
const listeners = new Set<Listener>();

function storageKey(ext: string): string {
  return `forge.blueprintNames.v1.${KotOR.ApplicationProfile?.GameKey ?? "game"}.${ext}`;
}

/** The name a blueprint shows under: its in-game name, else its tag, else `fallback`. */
export function blueprintDisplayName(root: KotOR.GFFStruct | undefined, fallback: string): string {
  if (!root) return fallback;
  const loc = (label: string): string => {
    if (!root.hasField(label)) return "";
    try {
      return String(root.getFieldByLabel(label).getCExoLocString()?.getValue() || "").trim();
    } catch {
      return "";
    }
  };
  const name = loc("LocalizedName") || [loc("FirstName"), loc("LastName")].filter(Boolean).join(" ");
  if (name) return name;
  if (root.hasField("Tag")) {
    const tag = String(root.getFieldByLabel("Tag").getValue() || "").trim();
    if (tag) return tag;
  }
  return fallback;
}

/** The names known so far for blueprints of type `ext`, by lower-case resref. */
export function blueprintNames(ext: string): Map<string, string> {
  let known = names.get(ext);
  if (!known) {
    known = new Map();
    try {
      const raw = window.localStorage?.getItem(storageKey(ext));
      if (raw) known = new Map(Object.entries(JSON.parse(raw) as Record<string, string>));
    } catch {
      // Read again from the game.
    }
    names.set(ext, known);
  }
  return known;
}

/** Whether every blueprint asked about so far has a name. */
export function blueprintNamesComplete(ext: string, resrefs: string[]): boolean {
  if (complete.has(ext)) return true;
  const known = blueprintNames(ext);
  return resrefs.every((resref) => known.has(resref.toLowerCase()));
}

/** Called with the type whenever more of its names are known. */
export function onBlueprintNames(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function announce(ext: string): void {
  listeners.forEach((listener) => {
    try {
      listener(ext);
    } catch (error) {
      console.warn("Blueprint names listener failed", error);
    }
  });
}

/**
 * Read the names of `resrefs` (type `ext`) that aren't known yet, with
 * `read` giving a blueprint's bytes. Listeners hear about them in batches;
 * the names are stored once all are read. One read per type runs at a time.
 */
export function readBlueprintNames(
  ext: string,
  resrefs: string[],
  read: (resref: string) => Promise<Uint8Array | undefined>,
): Promise<void> {
  const known = blueprintNames(ext);
  const pending = [...new Set(resrefs.map((resref) => resref.toLowerCase()))].filter((resref) => !known.has(resref));
  if (!pending.length) {
    complete.add(ext);
    return Promise.resolve();
  }
  const running = reading.get(ext);
  if (running) return running.then(() => readBlueprintNames(ext, resrefs, read));
  const job = (async () => {
    let next = 0;
    let sinceAnnounce = 0;
    const worker = async () => {
      while (next < pending.length) {
        const resref = pending[next++];
        let name = resref;
        try {
          const buffer = await read(resref);
          if (buffer?.byteLength) name = blueprintDisplayName(new KotOR.GFFObject(buffer).RootNode, resref);
        } catch {
          // Shown under its file name.
        }
        known.set(resref, name);
        if (++sinceAnnounce >= 48) {
          sinceAnnounce = 0;
          announce(ext);
        }
      }
    };
    await Promise.all(Array.from({ length: READS_AT_ONCE }, worker));
    complete.add(ext);
    try {
      window.localStorage?.setItem(storageKey(ext), JSON.stringify(Object.fromEntries(known)));
    } catch {
      // Kept for this session only.
    }
    announce(ext);
  })().finally(() => reading.delete(ext));
  reading.set(ext, job);
  return job;
}

/** Forget the names (the game data changed). */
export function clearBlueprintNames(): void {
  names.clear();
  complete.clear();
}
