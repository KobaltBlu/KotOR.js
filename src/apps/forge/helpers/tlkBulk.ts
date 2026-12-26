/**
 * Changes to many strings of a talk table at once: replacing text, and tables
 * kept in a spreadsheet.
 *
 * @file tlkBulk.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { TLKString } from "@core/resource/TLKString";
import type { TLKStringUpdate } from "@core/resource/TLKObject";

export interface TLKReplaceOptions { find: string; replace: string; matchCase?: boolean; wholeWords?: boolean }

export interface TLKReplacement {
  index: number;
  before: string;
  after: string;
  /** How many times the text was found in the string. */
  count: number;
  /** Where the first is. */
  at: number;
  length: number;
}

export function findTlkReplacements(strings: ArrayLike<TLKString>, options: TLKReplaceOptions): TLKReplacement[] {
  if (!options.find) return [];
  const escaped = options.find.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  const pattern = new RegExp(
    options.wholeWords ? `(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])` : escaped,
    options.matchCase ? "gu" : "giu",
  );
  const found: TLKReplacement[] = [];
  for (let index = 0; index < strings.length; index++) {
    const before = strings[index].getDisplayText();
    let count = 0;
    let at = 0;
    let length = 0;
    const after = before.replace(pattern, (match: string, offset: number) => {
      if (!count++) [at, length] = [offset, match.length];
      return options.replace;
    });
    if (after !== before) found.push({ index, before, after, count, at, length });
  }
  return found;
}

/* ------------------------------------------------------------------ CSV */

const COLUMNS = ["ID", "Text", "Sound", "Sound Length", "Volume Variance", "Pitch Variance"] as const;
type Column = (typeof COLUMNS)[number];

/** The shortest number that is still the same 32-bit float. */
function shortFloat(value: number): string {
  for (let digits = 1; digits < 9; digits++) {
    const short = Number(value.toPrecision(digits));
    if (Math.fround(short) === value) return String(short);
  }
  return String(value);
}

const quoted = (cell: string): string => (/[",;\t\r\n]|^\s|\s$/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell);

/** The whole table. It starts with a byte order mark, without which Excel misreads accents. */
export function tlkToCsv(strings: ArrayLike<TLKString>): string {
  const lines = [COLUMNS.join(",")];
  for (let i = 0; i < strings.length; i++) {
    const entry = strings[i];
    lines.push([
      String(i),
      entry.getDisplayText(),
      entry.getDisplaySoundResRef(),
      shortFloat(entry.getDisplaySoundLength()),
      String(entry.VolumeVariance >>> 0),
      String(entry.PitchVariance >>> 0),
    ].map(quoted).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/** A spreadsheet's text: UTF-8 or UTF-16, or Windows' own encoding, which Excel uses for plain "CSV". */
export function decodeCsv(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

interface CsvRow { cells: string[]; line: number }

export function parseCsv(text: string): CsvRow[] {
  const source = text.replace(/^\uFEFF/, "");
  // Excel separates by whatever the country it is set to uses.
  const header = source.slice(0, source.search(/[\r\n]|$/));
  const delimiter = [",", ";", "\t"].reduce((best, next) => (header.split(next).length > header.split(best).length ? next : best));
  const rows: CsvRow[] = [];
  let line = 1;
  let row: CsvRow = { cells: [], line };
  let cell = "";
  let inQuotes = false;
  const endRow = () => {
    row.cells.push(cell);
    cell = "";
    if (row.cells.some((value) => value !== "")) rows.push(row);
    row = { cells: [], line };
  };
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === "\n") line++;
    if (inQuotes) {
      if (ch !== '"') cell += ch;
      else if (source[i + 1] === '"') { cell += '"'; i++; }
      else inQuotes = false;
    } else if (ch === '"' && cell === "") {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.cells.push(cell);
      cell = "";
    } else if (ch === "\n") {
      endRow();
    } else if (ch !== "\r" || source[i + 1] !== "\n") {
      cell += ch;
    }
  }
  if (inQuotes) throw new Error(`The quotation mark opened in the row at line ${row.line} is never closed.`);
  endRow();
  return rows;
}

export interface TLKCsvChanges {
  changed: { index: number; update: TLKStringUpdate }[];
  /** Strings that follow the table's last, in order. */
  added: TLKStringUpdate[];
}

/** A spreadsheet changes the line breaks inside its cells. */
const sameText = (a: string, b: string): boolean => a.replace(/\r\n?/g, "\n") === b.replace(/\r\n?/g, "\n");

/**
 * What a CSV would change in the table. Strings and columns it doesn't have are
 * left alone. Throws an error saying what is wrong and where, before anything changes.
 */
export function readTlkCsv(text: string, strings: ArrayLike<TLKString>): TLKCsvChanges {
  const [header, ...rows] = parseCsv(text);
  const at = new Map<Column, number>();
  header?.cells.forEach((name, i) => {
    const column = COLUMNS.find((known) => known.toLowerCase() === name.trim().toLowerCase());
    if (column && !at.has(column)) at.set(column, i);
  });
  if (!at.has("ID")) throw new Error(`Its first row has no "ID" column. The columns are ${COLUMNS.join(", ")}.`);
  if (at.size < 2) throw new Error(`Its first row has none of the columns that can be imported: ${COLUMNS.slice(1).join(", ")}.`);

  const seen = new Set<number>();
  const changed: TLKCsvChanges["changed"] = [];
  const added = new Map<number, TLKStringUpdate>();
  for (const { cells, line } of rows) {
    const wrong = (what: string) => new Error(`Line ${line}: ${what}`);
    const cell = (column: Column): string | undefined => (at.has(column) ? cells[at.get(column)!] : undefined);
    const whole = (column: Column): number | undefined => {
      const value = cell(column)?.trim();
      if (value === undefined) return undefined;
      if (!/^\d+$/.test(value || "0") || Number(value) > 0xffffffff) throw wrong(`"${value}" is not a whole number (${column}).`);
      return Number(value);
    };
    const id = (cell("ID") ?? "").trim();
    if (!/^\d+$/.test(id)) throw wrong(id ? `"${id}" is not a string ID.` : "it has no string ID.");
    const index = Number(id);
    if (seen.has(index)) throw wrong(`string ${index} is in the file twice.`);
    seen.add(index);

    const entry = index < strings.length ? strings[index] : TLKString.createEmpty();
    const update: TLKStringUpdate = {};
    const value = cell("Text");
    if (value !== undefined && !sameText(value, entry.getDisplayText())) {
      const crlf = !/(^|[^\r])\n/.test(entry.getDisplayText()) && entry.getDisplayText().includes("\r\n");
      update.Value = crlf ? value.replace(/\r?\n/g, "\r\n") : value;
    }
    const sound = cell("Sound")?.trim();
    if (sound !== undefined && sound !== entry.getDisplaySoundResRef()) {
      if (sound.length > 16) throw wrong(`the sound name "${sound}" is longer than 16 letters.`);
      update.SoundResRef = sound;
    }
    const length = cell("Sound Length")?.trim();
    if (length !== undefined) {
      const seconds = Number(length.replace(",", "."));
      if (!Number.isFinite(seconds) || seconds < 0) throw wrong(`"${length}" is not a sound length in seconds.`);
      if (Math.fround(seconds) !== entry.getDisplaySoundLength()) update.SoundLength = TLKString.soundLengthFromSeconds(seconds);
    }
    const [volume, pitch] = [whole("Volume Variance"), whole("Pitch Variance")];
    if (volume !== undefined && volume !== entry.VolumeVariance >>> 0) update.VolumeVariance = volume;
    if (pitch !== undefined && pitch !== entry.PitchVariance >>> 0) update.PitchVariance = pitch;

    if (index >= strings.length) added.set(index, update);
    else if (Object.keys(update).length) changed.push({ index, update });
  }

  const inOrder = [...added].sort(([a], [b]) => a - b);
  inOrder.forEach(([index], i) => {
    const next = strings.length + i;
    if (index !== next) throw new Error(`String ${index} is new, but there is no string ${next}. New strings must follow the table's last one without a gap.`);
  });
  return { changed, added: inOrder.map(([, update]) => update) };
}
