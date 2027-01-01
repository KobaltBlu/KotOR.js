import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { createStore, del, entries, set } from "idb-keyval";
import type { Layer } from "@apps/forge/spell-designer/layers";
import { PIECE_TYPES, type PieceType } from "@apps/forge/spell-designer/pieceTypes";

/** A template as one file, to give to someone else. */
export const TEMPLATE_EXT = "layer";
const VERSION = 1;
const ABOUT = "template.json";
const MODEL = "model.mdl";
const MODEL_X = "model.mdx";
const STILL = "picture.webp";
const FILES = "files/";
export const LONGEST_NAME = 40;
/** The same template is the same file, whenever it is written. */
const WRITTEN = new Date(2000, 0, 1);
/** Much more than any layer needs. */
const MOST_BYTES = 256 * 1024 * 1024;

export type TemplateGame = "K1" | "K2";
export const TEMPLATE_GAMES: Record<TemplateGame, string> = { K1: "KotOR", K2: "KotOR II" };

/** A layer that someone made, with all it draws with that the game does not have. */
export interface Template {
  name: string;
  /** The game it was made for. */
  game: TemplateGame;
  layer: Pick<Layer, "type" | "parts" | "isGrouped">;
  /** An effect with nothing but the layer. */
  mdl: Uint8Array;
  mdx: Uint8Array;
  /** Pictures and models that it came with, by file name. */
  files: Record<string, Uint8Array>;
  /** Pictures and models of the game it uses. */
  needs: string[];
  /** What it looks like. */
  still?: Uint8Array;
}

/** One that is kept on this computer, for every project. */
export interface KeptTemplate extends Template { id: string }

export function writeTemplate({ name, game, layer, mdl, mdx, files, needs, still }: Template): Uint8Array {
  return zipSync({
    [ABOUT]: strToU8(JSON.stringify({ version: VERSION, name, game, ...layer, needs }, null, 1)),
    [MODEL]: mdl,
    [MODEL_X]: mdx,
    ...(still && { [STILL]: still }),
    ...Object.fromEntries(Object.entries(files).map(([file, bytes]) => [FILES + file, bytes])),
  }, { mtime: WRITTEN });
}

const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every((each) => typeof each === "string");

/** Reads a template's file. Throws what is wrong with it. */
export function readTemplate(bytes: Uint8Array): Template {
  let inside: Record<string, Uint8Array>;
  let size = 0;
  try {
    inside = unzipSync(bytes, { filter: ({ originalSize }) => (size += originalSize) <= MOST_BYTES });
  } catch {
    throw new Error("It is not a layer template.");
  }
  if (size > MOST_BYTES) throw new Error("It is too big for a layer template.");
  let about: Record<string, unknown>;
  try {
    about = JSON.parse(strFromU8(inside[ABOUT]));
  } catch {
    throw new Error("It is not a layer template.");
  }
  if (typeof about?.version === "number" && about.version > VERSION) throw new Error("It was made by a newer Forge.");
  const { name, game, type, parts, isGrouped, needs } = about ?? {};
  const isRight = about?.version === VERSION && typeof name === "string" && !!name.trim() && name.length <= LONGEST_NAME && Object.hasOwn(TEMPLATE_GAMES, String(game)) && Object.hasOwn(PIECE_TYPES, String(type))
    && isTexts(parts) && parts.length > 0 && isTexts(needs) && !!inside[MODEL] && !!inside[MODEL_X];
  if (!isRight) throw new Error("Something in it is missing or can't be read.");
  const files = Object.entries(inside).filter(([path]) => path.startsWith(FILES) && path !== FILES).map(([path, data]): [string, Uint8Array] => [path.slice(FILES.length).toLowerCase(), data]);
  // They go into a project under these names.
  const wrong = files.find(([file]) => !/^[\w-]{1,16}\.(tga|tpc|dds|txi|shape|mdl|mdx)$/.test(file));
  if (wrong) throw new Error(`It has a file in it that a layer does not need: ${wrong[0]}`);
  return {
    name: name.trim(), game: game as TemplateGame, layer: { type: type as PieceType, parts, ...(isGrouped === true && { isGrouped }) },
    mdl: inside[MODEL], mdx: inside[MODEL_X], files: Object.fromEntries(files), needs, ...(inside[STILL] && { still: inside[STILL] }),
  };
}

const store = createStore("kotor-forge-templates", "templates");

/** Every template on this computer, by name. One that can't be read is left where it is. */
export async function listTemplates(): Promise<KeptTemplate[]> {
  const kept = await entries<string, Uint8Array>(store);
  return kept.flatMap(([id, bytes]) => {
    try {
      return [{ ...readTemplate(bytes), id }];
    } catch (e) {
      console.error(`The template ${id} could not be read.`, e);
      return [];
    }
  }).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** Keep a template, in place of the one with this `id` if there is one. */
export async function keepTemplate(template: Template, id: string = crypto.randomUUID()): Promise<KeptTemplate> {
  await set(id, writeTemplate(template), store);
  // Without this, a browser that runs out of room may clear them.
  await navigator.storage?.persist?.().catch((): undefined => undefined);
  return { ...template, id };
}

export const deleteTemplate = (id: string): Promise<void> => del(id, store);

const isSame = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();
export const templateNamed = (name: string, all: readonly KeptTemplate[]): KeptTemplate | undefined => all.find((each) => isSame(each.name, name));

/** Why a template can't be called something, if it can't. */
export const templateNameProblem = (name: string): string | undefined => (name.trim() ? undefined : "A template needs a name.");

export function freeTemplateName(wanted: string, all: readonly KeptTemplate[]): string {
  if (!templateNamed(wanted, all)) return wanted;
  for (let i = 2; ; i++) {
    const end = ` ${i}`;
    const name = wanted.slice(0, LONGEST_NAME - end.length).trimEnd() + end;
    if (!templateNamed(name, all)) return name;
  }
}
