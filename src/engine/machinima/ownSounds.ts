import { del as idbDel, get as idbGet, set as idbSet, update as idbUpdate } from "idb-keyval";

/**
 * Sound files of the user's own, kept in the browser under their file names.
 * A sound clip names one with its extension, which none of the game's sounds
 * has. Each file has an entry of its own, so adding one does not copy the rest.
 *
 * @file ownSounds.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

const LIST_KEY = 'machinima_sounds';
const fileKey = (name: string) => `machinima_sound:${name.toLowerCase()}`;

export const SOUND_FILES = ['mp3', 'wav', 'ogg', 'oga', 'opus', 'm4a', 'aac', 'flac', 'webm'] as const;
const EXTENSION = new RegExp(`\\.(${SOUND_FILES.join('|')})$`, 'i');

/** Is it a file of the user's own, and not one of the game's sounds. */
export function isOwnSound(sound: string): boolean {
  return EXTENSION.test(sound.trim());
}

/** Every sound file added to this browser. */
export async function ownSoundNames(): Promise<string[]> {
  return [...(((await idbGet(LIST_KEY)) as string[] | undefined) ?? [])].sort((a, b) => a.localeCompare(b));
}

export async function readOwnSound(name: string): Promise<Uint8Array> {
  const file = (await idbGet(fileKey(name.trim()))) as Blob | undefined;
  if (!file) throw new Error('this browser does not have it');
  return new Uint8Array(await file.arrayBuffer());
}

/** Keep a file. One of the same name takes its place. */
export async function keepOwnSound(name: string, file: Blob): Promise<void> {
  await idbSet(fileKey(name), file);
  await idbUpdate<string[]>(LIST_KEY, (names = []) => [...names.filter((other) => other.toLowerCase() !== name.toLowerCase()), name]);
}

export async function forgetOwnSound(name: string): Promise<void> {
  await idbUpdate<string[]>(LIST_KEY, (names = []) => names.filter((other) => other.toLowerCase() !== name.toLowerCase()));
  await idbDel(fileKey(name));
}
