import { write } from "@apps/forge/combat-sim/ProjectTables";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import type { Layer, LayerCame, LayeredEffect, LayerSettings, PartCame } from "@apps/forge/spell-designer/layers";
import { SETTING_LIMITS } from "@apps/forge/spell-designer/layerSettings";
import { PART_KINDS, type PartKind } from "@apps/forge/spell-designer/parts";
import type { Frame, PartValues, Tracks } from "@apps/forge/spell-designer/partValues";
import { PIECE_TYPES, type PieceType } from "@apps/forge/spell-designer/pieceTypes";

/** The file beside an effect's model that says which layers it has. The games never read it. */
export const EFFECT_EXT = "effect";
const VERSION = 1;

/** What is kept of an effect beside its model. */
export interface EffectFile extends LayeredEffect {
  /** The copies of pictures in another color that were made for it. */
  tints: string[];
}

export function writeEffect({ layers, came, tints }: EffectFile): string {
  return `${JSON.stringify({ version: VERSION, layers, came, tints }, null, 1)}\n`;
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => !!value && typeof value === "object" && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isText = (value: unknown): value is string => typeof value === "string";
const isKey = <T extends object>(all: T, value: unknown): value is keyof T => isText(value) && Object.hasOwn(all, value);

function need(isRight: boolean, what: string): asserts isRight {
  if (!isRight) throw new Error(`${what} can't be read.`);
}

function numbers(value: unknown, count: number | undefined, what: string): number[] {
  need(Array.isArray(value) && value.every(isNumber) && (count === undefined || value.length === count), what);
  return value;
}

function texts(value: unknown, what: string): string[] {
  need(Array.isArray(value) && value.every(isText), what);
  return value;
}

function readTracks(value: unknown, what: string): Tracks {
  need(isObject(value) && Object.entries(value).every(([type, frames]) => Number.isInteger(Number(type)) && Array.isArray(frames) && frames.length > 0 && frames.every((frame) => isObject(frame) && isNumber(frame.time))), what);
  return value as Record<string, Frame[]>;
}

function readValues(value: unknown, what: string): PartValues {
  need(isObject(value) && isObject(value.changes), what);
  const { place, turn, rest, changes, picture, updateMode } = value;
  return {
    place: numbers(place, 3, what) as PartValues["place"],
    ...(turn !== undefined && { turn: numbers(turn, 4, what) as PartValues["turn"] }),
    rest: readTracks(rest, what),
    changes: Object.fromEntries(Object.entries(changes).map(([name, tracks]) => [name, readTracks(tracks, what)])),
    ...(isText(picture) && { picture }),
    ...(isText(updateMode) && { updateMode }),
  };
}

function readPart(value: unknown, what: string): PartCame {
  need(isObject(value) && isKey(PART_KINDS, value.kind), what);
  const { kind, type, span, shows, values } = value;
  need(type === undefined || isKey(PIECE_TYPES, type), what);
  need(shows === undefined || (isObject(shows) && isNumber(shows.otherwise)), what);
  return {
    kind: kind as PartKind,
    ...(type !== undefined && { type: type as PieceType }),
    ...(span !== undefined && { span: numbers(span, 2, what) as [number, number] }),
    ...(shows !== undefined && { shows: { types: numbers((shows as Json).types, undefined, what), otherwise: (shows as Json).otherwise as number } }),
    values: readValues(values, what),
  };
}

function readSettings(value: unknown, what: string): LayerSettings {
  need(isObject(value), what);
  const settings: LayerSettings = {};
  for (const [key, [least, most]] of Object.entries(SETTING_LIMITS) as [keyof typeof SETTING_LIMITS, readonly [number, number]][]) {
    const number = value[key];
    if (number === undefined) continue;
    need(isNumber(number) && number >= least && number <= most, what);
    settings[key] = number;
  }
  for (const key of ["color", "endColor"] as const) if (value[key] !== undefined) {
    const [r, g, b] = numbers(value[key], 3, what);
    settings[key] = [r, g, b];
  }
  if (value.colored !== undefined) settings.colored = texts(value.colored, what);
  return settings;
}

function readLayer(value: unknown, nth: number): Layer {
  const what = `Layer ${nth + 1}`;
  need(isObject(value) && isText(value.name) && isKey(PIECE_TYPES, value.type), what);
  const { came } = value;
  need(came === undefined || (isObject(came) && isObject(came.parts) && isNumber(came.length)), what);
  return {
    name: value.name,
    type: value.type as PieceType,
    parts: texts(value.parts, what),
    settings: readSettings(value.settings, what),
    ...(value.isGrouped === true && { isGrouped: true }),
    ...(came !== undefined && { came: { length: (came as Json).length as number, parts: Object.fromEntries(Object.entries((came as Json).parts as Json).map(([name, part]) => [name, readPart(part, what)])) } satisfies LayerCame }),
  };
}

/** Reads an effect's file. Throws what is wrong with it. */
export function readEffect(text: string): EffectFile {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch (e) {
    throw new Error(`It is not JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (!isObject(file) || !Array.isArray(file.layers)) throw new Error("It has no layers in it.");
  if (file.version !== VERSION) throw new Error(isNumber(file.version) && file.version > VERSION ? "It was made by a newer Forge." : `Its "version" has to be ${VERSION}.`);
  const { came } = file;
  need(came === undefined || (isObject(came) && isNumber(came.length)), "How long it was");
  return {
    layers: file.layers.map(readLayer),
    ...(came !== undefined && { came: { length: (came as Json).length as number, bursts: numbers((came as Json).bursts, undefined, "How long it was") } }),
    tints: file.tints === undefined ? [] : texts(file.tints, "Its list of pictures"),
  };
}

const besideOf = (path: string): string => path.replace(/\.mdl(\.ascii)?$/i, `.${EFFECT_EXT}`);

/** The file of an effect of the project, by where its model is. Undefined when it has none. */
export async function loadEffectFile(modelPath: string): Promise<EffectFile | undefined> {
  const path = besideOf(modelPath);
  if (!(await ProjectFileSystem.exists(path))) return undefined;
  return readEffect(new TextDecoder().decode(await ProjectFileSystem.readFile(path)));
}

export const saveEffectFile = (modelPath: string, file: EffectFile): Promise<void> => write(besideOf(modelPath), new TextEncoder().encode(writeEffect(file)));
