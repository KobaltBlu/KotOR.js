import type { TwoDAObject } from "@core/resource/TwoDAObject";
import { cellOf, setCells } from "@apps/forge/combat-sim/powerTable";

/** Where the numbers of one's own effects begin, clear of both games'. */
export const FIRST_OWN = 10000;
/** The games read an effect's number as 16 bits. */
const LAST_OWN = 65535;
export const isOwnEffect = (id: number): boolean => id >= FIRST_OWN;

export type ModelPlace = "head" | "chest" | "feet";
const MODEL_COLUMNS: Record<ModelPlace, string> = { head: "imp_headcon_node", chest: "imp_impact_node", feet: "imp_root_m_node" };
/** For bigger creatures. Without them, these show the model at the feet too. */
const BIG_FEET = ["imp_root_s_node", "imp_root_l_node", "imp_root_h_node"];
const PREFIX = "VFX_";

/** An effect as a form shows it. */
export interface EffectLook extends Record<ModelPlace, string> {
  name: string;
  /** It stays for as long as the script says. It plays once otherwise. */
  lasts: boolean;
  /** One of the looks that cover someone, by its number. The games show none on someone with a model at the feet. */
  body: string;
  /** Heard as it begins. */
  sound: string;
  /** Heard for as long as it lasts. */
  hum: string;
  /** How long it shakes the camera, in seconds. */
  shake: number;
}

export const EMPTY_LOOK: Readonly<EffectLook> = { name: "New Effect", lasts: false, head: "", chest: "", feet: "", body: "", sound: "", hum: "", shake: 0 };

/** What scripts call it. */
export const labelOf = (name: string): string => {
  const words = name.normalize("NFD").replace(/[^\w\s-]/g, "").split(/[\s_-]+/).filter(Boolean);
  return PREFIX + (words.join("_").toUpperCase() || "EFFECT");
};
/** VFX_COLD_FLAME as people say it. */
export const nameOfLabel = (label: string): string =>
  label.replace(/^VFX_/i, "").split("_").filter(Boolean).map((word) => word[0].toUpperCase() + word.slice(1).toLowerCase()).join(" ");

const rowOf = (table: TwoDAObject, id: number): number | undefined => {
  const found = Object.keys(table.rows).find((row) => Number(table.rows[Number(row)].__rowlabel) === id);
  return found === undefined ? undefined : Number(found);
};

/** An effect of the table as a form shows it. */
export function readLook(table: TwoDAObject, id: number): EffectLook | undefined {
  const row = rowOf(table, id);
  if (row === undefined) return undefined;
  const cell = (column: string) => cellOf(table, row, column);
  return {
    name: nameOfLabel(cell("label")),
    lasts: cell("type_fd").toUpperCase() !== "F",
    head: cell(MODEL_COLUMNS.head), chest: cell(MODEL_COLUMNS.chest), feet: cell(MODEL_COLUMNS.feet),
    body: cell("progfx_duration") || cell("progfx_impact"),
    sound: cell("soundimpact"), hum: cell("soundduration"),
    shake: Number(cell("shaketype")) === 2 ? Number(cell("shakeduration")) || 0 : 0,
  };
}

/** Why an effect can't be called something, if it can't. */
export function lookNameProblem(table: TwoDAObject, name: string, taken: Iterable<string>, id?: number): string | undefined {
  if (!/[a-z\d]/i.test(name)) return "Give it a name with letters or digits.";
  const label = labelOf(name);
  const isOther = Object.keys(table.rows).some((row) => cellOf(table, Number(row), "label").toUpperCase() === label && Number(table.rows[Number(row)].__rowlabel) !== id);
  return isOther || new Set(taken).has(label) ? `There is a ${label} already.` : undefined;
}

/** A name like `name` that no other effect has. */
export function freeLookName(table: TwoDAObject, name: string, taken: readonly string[]): string {
  if (!lookNameProblem(table, name, taken)) return name;
  for (let i = 2; ; i++) if (!lookNameProblem(table, `${name} ${i}`, taken)) return `${name} ${i}`;
}

/** Change an effect of one's own. */
export function writeLook(table: TwoDAObject, id: number, look: EffectLook): void {
  const row = rowOf(table, id);
  if (row === undefined) throw new Error(`The project has no effect ${id}.`);
  const shook = Number(cellOf(table, row, "shaketype")) === 2;
  setCells(table, row, {
    label: labelOf(look.name),
    type_fd: look.lasts ? "D" : "F",
    ...Object.fromEntries((["head", "chest", "feet"] as const).map((place) => [MODEL_COLUMNS[place], look[place].toLowerCase()])),
    ...Object.fromEntries(BIG_FEET.map((column) => [column, ""])),
    progfx_impact: look.lasts ? "" : look.body,
    progfx_duration: look.lasts ? look.body : "",
    soundimpact: look.sound, soundduration: look.lasts ? look.hum : "",
    ...(look.shake > 0 || shook ? { shaketype: look.shake > 0 ? "2" : "", shakeduration: look.shake > 0 ? String(look.shake) : "", shakedelay: "" } : {}),
  });
}

/** Add an effect that begins as `look`, with whatever else the row of `like` has. Returns its number. */
export function addLook(table: TwoDAObject, look: EffectLook, like?: number): number {
  const ids = Object.values(table.rows).map((row) => Number((row as { __rowlabel?: string }).__rowlabel)).filter(Number.isFinite);
  const id = Math.max(FIRST_OWN - 1, ...ids) + 1;
  if (id > LAST_OWN) throw new Error("The table has no number left for another effect.");
  const row = table.RowCount;
  const from = like === undefined ? undefined : rowOf(table, like);
  table.rows[row] = {
    ...Object.fromEntries(table.columns.map((column) => [column, "****"])),
    ...(from === undefined ? { orientwithground: "0" } : table.rows[from]),
    __index: row, __rowlabel: String(id),
  };
  table.RowCount++;
  table.CellCount = table.ColumnCount * table.RowCount;
  writeLook(table, id, look);
  return id;
}

export function removeLook(table: TwoDAObject, id: number): void {
  const row = rowOf(table, id);
  if (row === undefined || !isOwnEffect(id)) return;
  const kept = Object.keys(table.rows).map(Number).filter((each) => each !== row).map((each) => table.rows[each]);
  table.rows = Object.fromEntries(kept.map((each, i) => [i, { ...each, __index: i }]));
  table.RowCount = kept.length;
  table.CellCount = table.ColumnCount * table.RowCount;
}

/** Everything the table has of an effect, to put it back later. */
export type EffectRow = Readonly<Record<string, string>>;

export function copyRow(table: TwoDAObject, id: number): EffectRow | undefined {
  const row = rowOf(table, id);
  if (row === undefined) return undefined;
  const { __index, ...cells } = table.rows[row];
  return cells;
}

/** Have an effect of one's own be as it was when its row was copied, or gone if there was none. */
export function putRow(table: TwoDAObject, id: number, cells: EffectRow | undefined): void {
  if (!cells) return removeLook(table, id);
  const row = rowOf(table, id) ?? table.RowCount;
  table.rows[row] = { ...cells, __index: row };
  if (row < table.RowCount) return;
  table.RowCount++;
  table.CellCount = table.ColumnCount * table.RowCount;
}

/** The looks that cover someone, by number, called after the first effect that has each. Beams are left out: the games keep those for certain effects. */
export function bodyLooks(table: TwoDAObject): Map<string, string> {
  const looks = new Map<string, string>();
  for (const row of Object.keys(table.rows).map(Number)) {
    if (isOwnEffect(Number(table.rows[row].__rowlabel))) continue;
    for (const column of ["progfx_impact", "progfx_duration"]) {
      const look = cellOf(table, row, column);
      if (!look || (Number(look) >= 600 && Number(look) < 700) || looks.has(look)) continue;
      looks.set(look, nameOfLabel(cellOf(table, row, "label").replace(/^VFX_(?:IMP|DUR|PRO|FNF|COM|ARD)_/i, "")));
    }
  }
  return new Map([...looks].sort(([, a], [, b]) => a.localeCompare(b)));
}

/** Every value a column of the table has. */
export function soundsIn(table: TwoDAObject): string[] {
  const sounds = new Set(Object.keys(table.rows).flatMap((row) => ["soundimpact", "soundduration"].map((column) => cellOf(table, Number(row), column).toLowerCase())));
  sounds.delete("");
  return [...sounds].sort();
}
