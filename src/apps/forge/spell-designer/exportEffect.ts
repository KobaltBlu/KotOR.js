import { TwoDAObject } from "@core/resource/TwoDAObject";
import { cellOf } from "@apps/forge/combat-sim/powerTable";
import type { ExportFolder } from "@apps/forge/helpers/exportFolder";
import { addLook, EMPTY_LOOK, FIRST_OWN, freeLookName, isOwnEffect, nameOfLabel, readLook, writeLook, type EffectLook, type ModelPlace } from "@apps/forge/spell-builder/ownEffects";

export const TABLE = "visualeffects.2da";
/** Only the folder that the game is in has one. */
export const GAME_KEY = "chitin.key";
const PLACES: readonly ModelPlace[] = ["feet", "chest", "head"];

/** What becomes of a file in the folder. */
export type FileFate = "new" | "replaces" | "adds" | "same";
export interface PlannedFile { name: string; bytes: Uint8Array; fate: FileFate }

export interface ExportPlan {
  files: PlannedFile[];
  /** What scripts show the effect by. */
  number: number;
  /** It has another number there than in the project, because `takenBy` has that one or because it was put there before. */
  moved?: { from: number; takenBy?: string };
}

const numbersIn = (table: TwoDAObject): number[] => Object.values(table.rows).map((row) => Number((row as { __rowlabel?: string }).__rowlabel)).filter(Number.isFinite);
const rowOf = (table: TwoDAObject, id: number): number | undefined => {
  const found = Object.keys(table.rows).find((row) => Number(table.rows[Number(row)].__rowlabel) === id);
  return found === undefined ? undefined : Number(found);
};

const shows = (look: EffectLook | undefined, model: string): boolean => !!look && PLACES.some((place) => look[place].toLowerCase() === model.toLowerCase());

/** The project's own effect that shows a model, if there is one. */
export function effectWith(table: TwoDAObject, model: string): { id: number; look: EffectLook } | undefined {
  for (const id of numbersIn(table).filter(isOwnEffect)) {
    const look = readLook(table, id);
    if (look && shows(look, model)) return { id, look };
  }
  return undefined;
}

/** Give a model an effect to be shown by, or have the one it has play as the model does. Says whether the table changed. */
export function giveEffect(table: TwoDAObject, model: string, place: ModelPlace, lasts: boolean, taken: readonly string[]): { id: number; isChanged: boolean } {
  const known = effectWith(table, model);
  if (known) {
    if (known.look.lasts === lasts) return { id: known.id, isChanged: false };
    writeLook(table, known.id, { ...known.look, lasts });
    return { id: known.id, isChanged: true };
  }
  const name = freeLookName(table, nameOfLabel(model.replace(/^v_/i, "")) || EMPTY_LOOK.name, taken);
  return { id: addLook(table, { ...EMPTY_LOOK, name, lasts, [place]: model }), isChanged: true };
}

/**
 * Put an effect into another table, over the one it is there if it was put there before. The model that only
 * it has tells, since there is one file of that. Without one it is known by its name.
 */
export function putEffect(into: TwoDAObject, from: TwoDAObject, id: number, model?: string): { number: number; fate: FileFate; takenBy?: string } {
  const source = rowOf(from, id);
  if (source === undefined) throw new Error(`The project has no effect ${id}.`);
  const isSame = (row: number): boolean => into.columns.every((column) => column === "__rowlabel" || cellOf(into, row, column) === cellOf(from, source, column));
  const cells = Object.fromEntries(into.columns.map((column) => [column, cellOf(from, source, column) || "****"]));
  // It may have been put there before, under another number. Two effects can share a model, and then the other is not this one.
  const labelIn = (table: TwoDAObject, each: number): string => cellOf(table, rowOf(table, each)!, "label").toUpperCase();
  const label = labelIn(from, id);
  const others = new Set(numbersIn(from).filter((each) => isOwnEffect(each) && each !== id).map((each) => labelIn(from, each)));
  others.delete(label);
  const alike = numbersIn(into).filter((each) => isOwnEffect(each) && (model ? shows(readLook(into, each), model) && !others.has(labelIn(into, each)) : labelIn(into, each) === label));
  const known = alike.find((each) => each === id) ?? alike.find((each) => labelIn(into, each) === label) ?? alike[0];
  const there = rowOf(into, id);
  const takenBy = there !== undefined && known !== id ? cellOf(into, there, "label") || `effect ${id}` : undefined;
  if (known !== undefined) {
    const row = rowOf(into, known)!;
    const fate: FileFate = isSame(row) ? "same" : "replaces";
    into.rows[row] = { ...cells, __index: row, __rowlabel: String(known) };
    return { number: known, fate, takenBy };
  }
  const number = takenBy === undefined ? id : Math.max(FIRST_OWN - 1, ...numbersIn(into)) + 1;
  const row = into.RowCount;
  into.rows[row] = { ...cells, __index: row, __rowlabel: String(number) };
  into.RowCount++;
  into.CellCount = into.ColumnCount * into.RowCount;
  return { number, fate: "adds", takenBy };
}

export const isEqual = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((byte, i) => byte === b[i]);

/** What an export would do to a folder. Nothing is written yet. */
export async function planExport(folder: ExportFolder, files: readonly { name: string; bytes: Uint8Array }[], table: TwoDAObject, id: number, model: string): Promise<ExportPlan> {
  // By the spelling the folder has them in.
  const there = new Map((await folder.list()).map((name) => [name.toLowerCase(), name]));
  if (there.has(GAME_KEY)) throw new Error("That is the game's own folder. Pick the Override folder in it.");
  const planned = await Promise.all(files.map(async ({ name, bytes }): Promise<PlannedFile> => {
    const known = there.get(name.toLowerCase());
    if (!known) return { name: name.toLowerCase(), bytes, fate: "new" };
    return { name: known, bytes, fate: isEqual(await folder.read(known), bytes) ? "same" : "replaces" };
  }));
  const known = there.get(TABLE);
  if (!known) return { files: [...planned, { name: TABLE, bytes: table.toExportBuffer(), fate: "new" }], number: id };
  const into = new TwoDAObject(await folder.read(known));
  if (!into.RowCount || !into.columns.includes("label")) throw new Error(`The ${known} in that folder can't be read, so nothing can be added to it.`);
  const { number, fate, takenBy } = putEffect(into, table, id, model);
  return {
    files: [...planned, { name: known, bytes: into.toExportBuffer(), fate: fate === "replaces" ? "adds" : fate }],
    number,
    ...(number !== id ? { moved: { from: id, takenBy } } : {}),
  };
}

/** Do what was planned. The table goes last, so that it never names what is not there. */
export async function writeExport(folder: ExportFolder, { files }: ExportPlan): Promise<number> {
  const changed = files.filter(({ fate }) => fate !== "same");
  for (const { name, bytes } of changed) await folder.write(name, bytes);
  return changed.length;
}
