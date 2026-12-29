/**
 * Look for text inside a game file: field values, table cells, script lines,
 * talk table entries, and the names models and compiled scripts refer to.
 *
 * @file contentSearch.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import * as KotOR from "@apps/forge/KotOR";

export interface ContentQuery {
  text: string;
  /** The whole value, as when looking for where a file is used by name. */
  wholeName?: boolean;
  matchCase?: boolean;
}

export interface ContentHit {
  /** Where in the file: "line 12", a field path, or a row and column. */
  where: string;
  text: string;
  line?: number;
}

const TEXT_EXTS = new Set(["nss", "txt", "txi", "vis", "lyt", "ini"]);
const GFF_EXTS = new Set([
  "are", "bic", "dlg", "fac", "git", "gff", "gui", "ifo", "jrl", "pth", "res",
  "utc", "utd", "ute", "uti", "utm", "utp", "uts", "utt", "utw",
]);
/** Files that only name others: the names are looked for as they are. */
const NAME_EXTS = new Set(["mdl", "ncs"]);
const OTHER_EXTS = new Set(["2da", "tlk", "ssf"]);

export const extensionOf = (name: string): string => {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
};

/** Whether this kind of file can be looked into. */
export function isSearchable(name: string): boolean {
  const ext = extensionOf(name);
  return TEXT_EXTS.has(ext) || GFF_EXTS.has(ext) || NAME_EXTS.has(ext) || OTHER_EXTS.has(ext);
}

const MAX_TEXT = 200;
/** A file with more hits than this lists the first ones. */
export const MAX_HITS_PER_FILE = 200;

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Does a value match? A whole name is a value by itself, or a word of a longer text. */
function matcher(query: ContentQuery): (value: string) => boolean {
  const source = escapeRegExp(query.text);
  const pattern = new RegExp(query.wholeName ? `(?<![A-Za-z0-9_])${source}(?![A-Za-z0-9_])` : source, query.matchCase ? "" : "i");
  return (value) => pattern.test(value);
}

/** The part of a long text around the match. */
function excerpt(value: string, query: ContentQuery): string {
  const flat = value.replace(/\s+/g, " ").trim();
  if (flat.length <= MAX_TEXT) return flat;
  const at = Math.max(0, flat.toLowerCase().indexOf(query.text.toLowerCase()));
  const start = Math.max(0, Math.min(at - 60, flat.length - MAX_TEXT));
  return `${start > 0 ? "…" : ""}${flat.slice(start, start + MAX_TEXT)}${start + MAX_TEXT < flat.length ? "…" : ""}`;
}

const latin1 = new TextDecoder("latin1");

type AddHit = (hit: ContentHit) => boolean;

function searchLines(text: string, matches: (value: string) => boolean, query: ContentQuery, add: AddHit): void {
  const lines = text.split(/\r\n|\r|\n/);
  for (let i = 0; i < lines.length; i++) {
    if (matches(lines[i]) && !add({ where: `line ${i + 1}`, text: excerpt(lines[i], query), line: i + 1 })) return;
  }
}

function searchStruct(struct: KotOR.GFFStruct, path: string, matches: (value: string) => boolean, query: ContentQuery, add: AddHit): boolean {
  for (const field of struct.getFields()) {
    const where = path ? `${path}.${field.getLabel()}` : field.getLabel();
    switch (field.getType()) {
      case KotOR.GFFDataType.CEXOSTRING:
      case KotOR.GFFDataType.RESREF: {
        const value = String(field.getValue() ?? "");
        if (value && matches(value) && !add({ where, text: excerpt(value, query) })) return false;
        break;
      }
      case KotOR.GFFDataType.CEXOLOCSTRING: {
        const loc = field.getCExoLocString();
        const texts = loc.stringCount() ? loc.getStrings().map((sub) => sub.getString()) : [loc.getValue()];
        const found = texts.find((value) => value && matches(value));
        if (found && !add({ where, text: excerpt(found, query) })) return false;
        break;
      }
      case KotOR.GFFDataType.STRUCT:
      case KotOR.GFFDataType.LIST: {
        const children = field.getChildStructs();
        const list = field.getType() === KotOR.GFFDataType.LIST;
        for (let i = 0; i < children.length; i++) {
          if (!searchStruct(children[i], list ? `${where}[${i}]` : where, matches, query, add)) return false;
        }
        break;
      }
    }
  }
  return true;
}

/** Everything in a file that matches. A damaged file has nothing to find. */
export function searchContent(name: string, data: Uint8Array, query: ContentQuery): ContentHit[] {
  if (!query.text || !data?.length) return [];
  const ext = extensionOf(name);
  const matches = matcher(query);
  const hits: ContentHit[] = [];
  const add: AddHit = (hit) => {
    hits.push(hit);
    return hits.length < MAX_HITS_PER_FILE;
  };

  if (TEXT_EXTS.has(ext)) {
    searchLines(latin1.decode(data), matches, query, add);
    return hits;
  }
  // A name is stored as it is typed, so a file without it anywhere needs no reading.
  if ((query.wholeName || NAME_EXTS.has(ext)) && ext !== "ssf") {
    const raw = latin1.decode(data);
    if (!matches(raw)) return hits;
    if (NAME_EXTS.has(ext)) {
      add({ where: ext === "mdl" ? "model data" : "compiled script", text: query.text });
      return hits;
    }
  }
  if (GFF_EXTS.has(ext)) {
    const gff = new KotOR.GFFObject(data);
    if (!gff.error) searchStruct(gff.RootNode, "", matches, query, add);
    return hits;
  }
  if (ext === "2da") {
    const table = new KotOR.TwoDAObject(data);
    for (const row of Object.values(table.rows) as Array<Record<string, unknown>>) {
      for (const column of table.columns) {
        if (column === "__rowlabel" || column === "__index") continue;
        const value = String(row[column] ?? "");
        if (value && value !== "****" && matches(value)
          && !add({ where: `row ${row.__rowlabel ?? row.__index}, ${column}`, text: excerpt(value, query) })) return hits;
      }
    }
    return hits;
  }
  if (ext === "tlk") {
    const table = new KotOR.TLKObject();
    table.loadFromBuffer(data);
    const strings = table.TLKStrings;
    for (let i = 0; i < strings.length; i++) {
      const value = strings[i]?.Value ?? "";
      if (value && matches(value) && !add({ where: `string ${i}`, text: excerpt(value, query) })) return hits;
    }
    return hits;
  }
  if (ext === "ssf") {
    const refs = new KotOR.SSFObject(data).sound_refs;
    for (let i = 0; i < refs.length; i++) {
      const value = refs[i] === 0xffffffff ? "" : KotOR.TLKManager.TLKStrings[refs[i]]?.Value ?? "";
      if (value && matches(value) && !add({ where: `slot ${i + 1}`, text: excerpt(value, query) })) return hits;
    }
  }
  return hits;
}
