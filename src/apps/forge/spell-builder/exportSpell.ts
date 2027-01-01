import { fitsWindows1252 } from "@core/binary/windows1252";
import { TLKObject } from "@core/resource/TLKObject";
import { TwoDAObject } from "@core/resource/TwoDAObject";
import { cellOf, FAMILIES, freePlace, neededPowers, rowOfLabel } from "@apps/forge/combat-sim/powerTable";
import type { ExportFolder } from "@apps/forge/helpers/exportFolder";
import { GAME_KEY, isEqual, putEffect, TABLE as EFFECTS, type FileFate, type PlannedFile } from "@apps/forge/spell-designer/exportEffect";

const POWERS = "spells.2da";
const TEXT = "dialog.tlk";
/** The text as it was before the first export. */
export const TEXT_BEFORE = "dialog_before_forge.tlk";
const WORDING = { name: "name", description: "spelldesc" } as const;
/** Only one of the two games has each. */
const PROGRAMS = { k1: "swkotor.exe", k2: "swkotor2.exe" };
const GAMES = { k1: "KotOR", k2: "KotOR II" };

/** Where a spell goes: the game's own folder with the Override folder in it, or any other folder alone. */
export interface SpellFolder { files: ExportFolder; game?: ExportFolder }

export interface OwnEffect {
  id: number;
  name: string;
  /** The project's model that it shows, if it shows one. */
  model?: string;
}

/** What the project has of a spell. */
export interface SpellExport {
  game: "k1" | "k2";
  script: string;
  /** The script compiled for the numbers that its effects have in the folder. */
  compile(numbers: ReadonlyMap<number, number>): Promise<Uint8Array>;
  /** Models, pictures and sounds. */
  files: readonly { name: string; bytes: Uint8Array }[];
  effects: { table: TwoDAObject; own: readonly OwnEffect[] };
  /** None while it is only a script. */
  power?: { table: TwoDAObject; row: number; name: string; description: string };
  /** The game's tables and text, for a folder that has none. */
  ofGame: { effects(): Promise<TwoDAObject>; powers(): Promise<TwoDAObject>; text(line: number): string | undefined };
}

export interface PlannedSpellFile extends PlannedFile {
  /** In the game's own folder, beside the Override folder. */
  isBeside?: boolean;
  /** What is put into a table that keeps the rest of what it has. */
  gets?: string;
}

export interface SpellPlan {
  files: PlannedSpellFile[];
  effects: { name: string; number: number; fate: FileFate; moved?: { from: number; takenBy?: string } }[];
  power?: {
    row: number;
    /** Another row than in the project. */
    from?: number;
    /** Its name or description is not in the text that this folder's game reads. */
    isUnnamed: boolean;
    /** Powers it needs first that are not there. */
    missing: string[];
  };
}

/** The folder with the names of what is in it, by any spelling. */
async function look(folder: ExportFolder) {
  const there = new Map((await folder.list()).map((name) => [name.toLowerCase(), name]));
  return {
    has: (name: string) => there.has(name),
    nameOf: (name: string) => there.get(name.toLowerCase()) ?? name.toLowerCase(),
    read: async (name: string) => (there.has(name.toLowerCase()) ? folder.read(there.get(name.toLowerCase())!) : undefined),
  };
}

function readTable(bytes: Uint8Array, name: string): TwoDAObject {
  const table = new TwoDAObject(bytes);
  if (!table.RowCount || !table.columns.includes("label")) throw new Error(`The ${name} in that folder can't be read, so nothing can be added to it.`);
  return table;
}

/**
 * Put a power into another table, over the one that runs the same script if there is one. `wording` has the lines
 * of its name and description. What it has none for stays as it is there.
 */
export function putPower(into: TwoDAObject, from: TwoDAObject, row: number, wording: Partial<Record<string, string>>): { row: number; fate: FileFate; missing: string[] } {
  const script = cellOf(from, row, "impactscript").toLowerCase();
  const rows = Object.keys(into.rows).map(Number);
  const known = rows.find((each) => cellOf(into, each, "impactscript").toLowerCase() === script);
  const at = known ?? into.RowCount;
  const missing: string[] = [];
  /** The same powers by the rows they have there. */
  const there = (cell: string): string => neededPowers(cell).flatMap((each) => {
    const label = cellOf(from, each, "label");
    if (cellOf(into, each, "label") === label) return [each];
    const found = label ? rowOfLabel(into, label.toUpperCase()) : -1;
    if (found >= 0) return [found];
    missing.push(label || `power ${each}`);
    return [];
  }).join("_");

  const cells: Record<string, string> = Object.fromEntries(into.columns.map((column) => [column, cellOf(from, row, column)]));
  for (const column of ["prerequisites", "masterspell"]) if (cells[column]) cells[column] = there(cells[column]);
  for (const family of FAMILIES) {
    if (!cells[family]) continue;
    // Two in one place on the level-up chart, and only one could be picked.
    const isTaken = rows.some((each) => each !== known && cellOf(into, each, family) === cells[family]);
    cells[family] = (known !== undefined && cellOf(into, known, family)) || (isTaken ? String(freePlace(into, family)) : cells[family]);
  }
  for (const column of Object.values(WORDING)) cells[column] = wording[column] ?? (known === undefined ? "" : cellOf(into, known, column));

  const isSame = known !== undefined && into.columns.every((column) => column.startsWith("__") || cellOf(into, known, column) === cells[column]);
  into.rows[at] = { ...Object.fromEntries(into.columns.map((column) => [column, cells[column] || "****"])), __index: at, __rowlabel: String(at) };
  if (known === undefined) {
    into.RowCount++;
    into.CellCount = into.ColumnCount * into.RowCount;
  }
  return { row: at, fate: isSame ? "same" : known === undefined ? "adds" : "replaces", missing };
}

/** Lines for some wording in the game's text: ones that say just that, or new ones at the end. No line that is there changes. */
export function putText(strings: TLKObject, texts: readonly string[]): { lines: number[]; isChanged: boolean } {
  let isChanged = false;
  const lines = texts.map((text) => {
    for (let line = 0; line < strings.getStringCount(); line++) if (strings.GetStringById(line) === text) return line;
    isChanged = true;
    const line = strings.appendString();
    strings.updateString(line, { Value: text });
    return line;
  });
  return { lines, isChanged };
}

/** What exporting a spell would do to a folder. Nothing is written yet. */
export async function planSpellExport({ files: into, game }: SpellFolder, spell: SpellExport): Promise<SpellPlan> {
  const there = await look(into);
  const beside = game && await look(game);
  if (there.has(GAME_KEY)) throw new Error("That game has no Override folder. Make one in it first.");
  const other = spell.game === "k1" ? "k2" : "k1";
  if (beside?.has(PROGRAMS[other])) throw new Error(`That is ${GAMES[other]}, and this spell is for ${GAMES[spell.game]}.`);

  const plain = async (name: string, bytes: Uint8Array): Promise<PlannedSpellFile> => {
    const now = await there.read(name);
    return { name: there.nameOf(name), bytes, fate: !now ? "new" : isEqual(now, bytes) ? "same" : "replaces" };
  };
  /** A table with something put into it. One that was not there is new, and holds the game's rows too. */
  const table = async (name: string, ofGame: () => Promise<TwoDAObject>, gets: string, change: (table: TwoDAObject) => boolean): Promise<PlannedSpellFile> => {
    const now = await there.read(name);
    const own = now ? readTable(now, there.nameOf(name)) : await ofGame();
    const isChanged = change(own);
    return { name: there.nameOf(name), bytes: own.toExportBuffer(), fate: !now ? "new" : isChanged ? "adds" : "same", gets };
  };

  const files = await Promise.all(spell.files.map(({ name, bytes }) => plain(name, bytes)));
  const effects: SpellPlan["effects"] = [];
  const { own } = spell.effects;
  if (own.length) {
    files.push(await table(EFFECTS, spell.ofGame.effects, own.length === 1 ? "this effect" : "these effects", (theirs) => {
      for (const { id, name, model } of own) {
        const { number, fate, takenBy } = putEffect(theirs, spell.effects.table, id, model);
        effects.push({ name, number, fate, ...(number !== id ? { moved: { from: id, takenBy } } : {}) });
      }
      return effects.some(({ fate }) => fate !== "same");
    }));
  }
  files.push(await plain(`${spell.script}.ncs`, await spell.compile(new Map(own.map(({ id }, i) => [id, effects[i].number])))));
  if (!spell.power) return { files, effects };

  const { power } = spell;
  const wording: Partial<Record<string, string>> = {};
  let isUnnamed = false;
  const said = Object.entries(WORDING).filter(([part]) => power[part as keyof typeof WORDING]) as [keyof typeof WORDING, string][];
  for (const [part, column] of Object.entries(WORDING)) if (!power[part as keyof typeof WORDING]) wording[column] = "";
  if (said.some(([part]) => !fitsWindows1252(power[part]))) throw new Error("The game has no letters for some of its name or description.");
  const text = game && await beside!.read(TEXT);
  if (text) {
    const strings = new TLKObject();
    strings.loadFromBuffer(text);
    const { lines, isChanged } = putText(strings, said.map(([part]) => power[part]));
    said.forEach(([, column], i) => { wording[column] = String(lines[i]); });
    if (isChanged) {
      if (!beside!.has(TEXT_BEFORE)) files.push({ name: TEXT_BEFORE, bytes: text, fate: "new", isBeside: true });
      files.push({ name: beside!.nameOf(TEXT), bytes: strings.toExportBuffer(), fate: "adds", isBeside: true, gets: "its name and description" });
    }
  } else {
    for (const [part, column] of said) {
      const line = cellOf(power.table, power.row, column);
      if (line && spell.ofGame.text(Number(line)) === power[part]) wording[column] = line;
      else isUnnamed = true;
    }
  }

  let put!: ReturnType<typeof putPower>;
  // Last, so that it never names what is not there.
  files.push(await table(POWERS, spell.ofGame.powers, "this Force power", (theirs) => {
    put = putPower(theirs, power.table, power.row, wording);
    return put.fate !== "same";
  }));
  return { files, effects, power: { row: put.row, isUnnamed, missing: put.missing, ...(put.row !== power.row ? { from: power.row } : {}) } };
}

/** Do what was planned. Returns how many files were written. */
export async function writeSpellExport({ files: into, game }: SpellFolder, { files }: SpellPlan): Promise<number> {
  const changed = files.filter(({ fate }) => fate !== "same");
  for (const { name, bytes, isBeside } of changed) await (isBeside ? game! : into).write(name, bytes);
  return changed.length;
}
