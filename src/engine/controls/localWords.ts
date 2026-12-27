import { ResourceTypes } from "@core/resource/ResourceTypes";
import { ResourceLoader } from "@engine/loaders";
import { TLKManager } from "@core/managers/TLKManager";

/** Each file's lines per language, and the lines used here. */
const LINES_PER_LANGUAGE = { gamepad: 8, custom: 11 } as const;

export enum PadWord {
  MENUS = 0,
  SOLO_PARTY = 2,
  STEALTH = 3,
  QUICK_SAVE = 4,
  FREE_LOOK = 5,
  SWITCH_WEAPONS = 6,
}

export enum KeyWord {
  SPACE = 7,
  ESCAPE = 8,
  CAPS_LOCK = 9,
}

type WordFile = keyof typeof LINES_PER_LANGUAGE;

/** Which block of a file a talk table language reads: English, French, Italian, German, Spanish in the files. */
const LANGUAGE_BLOCK: Record<number, number> = { 0: 0, 1: 1, 2: 3, 3: 2, 4: 4 };

const files: Partial<Record<WordFile, string[]>> = {};

/** Read the word lists TSL ships next to its talk table. K1 has none. */
export async function loadLocalWords(): Promise<void> {
  for(const name of Object.keys(LINES_PER_LANGUAGE) as WordFile[]){
    const data = await ResourceLoader.loadResource(ResourceTypes.txt, name).catch((): undefined => undefined);
    setLocalWords(name, data?.length ? new TextDecoder().decode(data) : undefined);
  }
}

export function setLocalWords(name: WordFile, text: string | undefined): void {
  files[name] = text?.split(/\r?\n/);
}

function localWord(name: WordFile, line: number): string | undefined {
  const block = LANGUAGE_BLOCK[TLKManager.TLKObject?.LanguageID ?? 0] ?? 0;
  return files[name]?.[block * LINES_PER_LANGUAGE[name] + line]?.trim() || undefined;
}

/** A pad menu word in the game's language, when the game has it. */
export const padWord = (word: PadWord) => localWord('gamepad', word);

/** A key's name in the game's language, when the game has it. */
export const keyWord = (word: KeyWord) => localWord('custom', word);
