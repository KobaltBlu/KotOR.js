/**
 * Inspect and flatten a module.rim /.erf /.mod into a Forge project folder.
 *
 * @file importModuleArchive.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { ERFObject } from "@core/resource/ERFObject";
import { GFFObject } from "@core/resource/GFFObject";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { RIMObject } from "@core/resource/RIMObject";
import { KEYManager } from "@core/managers/KEYManager";

export type ModuleArchiveKind = "rim" | "erf" | "mod";

export interface ModuleArchiveEntry {
  resRef: string;
  resType: number;
  filename: string;
  data: Uint8Array;
}

export interface ModuleArchivePreview {
  kind: ModuleArchiveKind;
  filename: string;
  resourceCount: number;
  hasModuleIfo: boolean;
  entryArea?: string;
  /** True when entry-area `.lyt` is present in the archive (or companion merge set). */
  hasLayout: boolean;
  /** True when entry-area `.vis` is present in the archive (or companion merge set). */
  hasVis: boolean;
  /** Archive lacks.lyt but KEY/BIF has it. */
  layoutInGame: boolean;
  /** Archive lacks.vis but KEY/BIF has it. */
  visInGame: boolean;
  warnings: string[];
  isCompanionRim: boolean;
}

export interface NamedArchive {
  name: string;
  buffer: Uint8Array;
}

export interface ImportModuleArchiveOptions {
  buffer: Uint8Array;
  filename: string;
  /** The module's other archives, unpacked after the main one. */
  companions?: Uint8Array[];
  overwriteExisting?: boolean;
  exists?: (path: string) => Promise<boolean>;
  writeFile?: (path: string, data: Uint8Array) => Promise<boolean>;
  onProgress?: (current: number, total: number, filename: string) => void;
}

export interface ImportModuleArchiveResult {
  ok: boolean;
  reason?: string;
  needsOverwrite?: boolean;
  written: string[];
  entryArea?: string;
  hasModuleIfo: boolean;
  hasLayout?: boolean;
  hasVis?: boolean;
  layoutInGame?: boolean;
  visInGame?: boolean;
  warnings?: string[];
}

/** Browsers take a while to finish each file, but do many side by side. */
const WRITES_AT_ONCE = 16;

const IFO_TYPE = ResourceTypes.ifo;
const LYT_TYPE = ResourceTypes.lyt;
const VIS_TYPE = ResourceTypes.vis;

function archiveMagic(buffer: Uint8Array): string {
  if (!buffer || buffer.byteLength < 4) {
    return "";
  }
  return String.fromCharCode(buffer[0], buffer[1], buffer[2], buffer[3]);
}

export function archiveKindFromFilename(filename: string): ModuleArchiveKind {
  const ext = String(filename || "").split(".").pop()?.toLowerCase();
  if (ext === "rim") {
    return "rim";
  }
  if (ext === "mod") {
    return "mod";
  }
  return "erf";
}

export function isCompanionRimFilename(filename: string): boolean {
  const base = basenameNoDir(filename);
  const name = stripExtension(base).toLowerCase();
  const ext = extensionOf(base).toLowerCase();
  return ext === "rim" && name.endsWith("_s");
}

/** Names of the archives the rest of a .rim module can be in. */
export function companionFilenames(filename: string): string[] {
  const base = basenameNoDir(filename);
  if (extensionOf(base).toLowerCase() !== "rim") return [];
  const name = stripExtension(base);
  return [`${name}_s.rim`, `${name}_dlg.erf`];
}

function basenameNoDir(filename: string): string {
  const normalized = String(filename || "").replace(/\\/g, "/");
  const slash = normalized.lastIndexOf("/");
  return slash >= 0 ? normalized.slice(slash + 1) : normalized;
}

function stripExtension(filename: string): string {
  const idx = filename.lastIndexOf(".");
  return idx > 0 ? filename.slice(0, idx) : filename;
}

function extensionOf(filename: string): string {
  const idx = filename.lastIndexOf(".");
  return idx > 0 ? filename.slice(idx + 1) : "";
}

function sliceResource(buffer: Uint8Array, offset: number, size: number): Uint8Array {
  const start = Math.max(0, offset | 0);
  const end = Math.min(buffer.byteLength, start + Math.max(0, size | 0));
  return buffer.slice(start, end);
}

function resourceFilename(resRef: string, resType: number): string | undefined {
  const ext = ResourceTypes.getKeyByValue(resType);
  if (typeof ext !== "string" || !ext.length) {
    return undefined;
  }
  const ref = String(resRef || "").trim().toLowerCase();
  if (!ref.length) {
    return undefined;
  }
  return `${ref}.${ext}`;
}

/** @param leftOut Told of each resource that can't be a file here, as its type isn't known. */
export async function loadModuleArchiveEntries(buffer: Uint8Array, leftOut?: string[]): Promise<ModuleArchiveEntry[]> {
  const bytes = buffer.slice();
  const magic = archiveMagic(bytes);
  if (magic === "RIM ") {
    const rim = new RIMObject(bytes);
    await rim.load();
    const out: ModuleArchiveEntry[] = [];
    for (let i = 0; i < rim.resources.length; i++) {
      const res = rim.resources[i];
      const filename = resourceFilename(res.resRef, res.resType);
      if (!filename) {
        leftOut?.push(`${res.resRef || "(no name)"} (type ${res.resType})`);
        continue;
      }
      out.push({
        resRef: res.resRef,
        resType: res.resType,
        filename,
        data: sliceResource(bytes, res.offset, res.size),
      });
    }
    return out;
  }
  const erf = new ERFObject(bytes);
  await erf.load();
  const out: ModuleArchiveEntry[] = [];
  for (let i = 0; i < erf.keyList.length; i++) {
    const key = erf.keyList[i];
    const res = erf.resources[key.resId];
    if (!res) {
      continue;
    }
    const filename = resourceFilename(key.resRef, key.resType);
    if (!filename) {
      leftOut?.push(`${key.resRef || "(no name)"} (type ${key.resType})`);
      continue;
    }
    const data = res.data instanceof Uint8Array && res.data.byteLength
      ? res.data.slice()
      : sliceResource(bytes, res.offset, res.size);
    out.push({
      resRef: key.resRef,
      resType: key.resType,
      filename,
      data,
    });
  }
  return out;
}

function findModuleIfo(entries: ModuleArchiveEntry[]): ModuleArchiveEntry | undefined {
  return entries.find((entry) => entry.resRef === "module" && entry.resType === IFO_TYPE);
}

function readEntryArea(ifo: ModuleArchiveEntry): string | undefined {
  try {
    const gff = new GFFObject(ifo.data);
    const field = gff.RootNode?.getFieldByLabel("Mod_Entry_Area");
    const value = field?.getValue?.();
    const text = typeof value === "string" ? value.trim() : "";
    return text.length ? text : undefined;
  } catch {
    return undefined;
  }
}

function entryResRefMatches(entry: ModuleArchiveEntry, resRef: string): boolean {
  return String(entry.resRef || "").trim().toLowerCase() === resRef;
}

function archiveHasRes(entries: ModuleArchiveEntry[], resRef: string, resType: number): boolean {
  const ref = String(resRef || "").trim().toLowerCase();
  if (!ref.length) {
    return false;
  }
  return entries.some((entry) => entry.resType === resType && entryResRefMatches(entry, ref));
}

/** True when KEY/BIF can Demand this resource — incomplete-module case. */
export function gameHasResource(resRef: string, resType: number): boolean {
  const ref = String(resRef || "").trim().toLowerCase();
  if (!ref.length) {
    return false;
  }
  try {
    return !!KEYManager.Key?.getFileKey?.(ref, resType);
  } catch {
    return false;
  }
}

/** Layout/VIS presence + warnings for Mod_Entry_Area. */
export function layoutPresenceForEntries(
  entries: ModuleArchiveEntry[],
  entryArea?: string,
): { hasLayout: boolean; hasVis: boolean; warnings: string[]; layoutInGame: boolean; visInGame: boolean } {
  const area = String(entryArea || "").trim();
  if (!area.length) {
    return { hasLayout: false, hasVis: false, warnings: [], layoutInGame: false, visInGame: false };
  }
  const hasLayout = archiveHasRes(entries, area, LYT_TYPE);
  const hasVis = archiveHasRes(entries, area, VIS_TYPE);
  const layoutInGame = !hasLayout && gameHasResource(area, LYT_TYPE);
  const visInGame = !hasVis && gameHasResource(area, VIS_TYPE);
  // The game keeps the layouts of its own modules outside their archives, so a
  // layout the game provides is the usual case and nothing to warn about.
  const warnings: string[] = [];
  if (!hasLayout && !layoutInGame) {
    warnings.push(
      `Entry area "${area}" has no .lyt in the archive or game files (would load 0 layout rooms).`,
    );
  }
  if (!hasVis && !visInGame) {
    warnings.push(`Entry area "${area}" has no .vis in the archive or game files.`);
  }
  return { hasLayout, hasVis, warnings, layoutInGame, visInGame };
}

export async function inspectModuleArchive(
  buffer: Uint8Array,
  filename: string,
): Promise<ModuleArchivePreview> {
  const entries = await loadModuleArchiveEntries(buffer);
  const ifo = findModuleIfo(entries);
  const entryArea = ifo ? readEntryArea(ifo) : undefined;
  const layout = layoutPresenceForEntries(entries, entryArea);
  return {
    kind: archiveKindFromFilename(filename),
    filename: basenameNoDir(filename),
    resourceCount: entries.length,
    hasModuleIfo: !!ifo,
    entryArea,
    hasLayout: layout.hasLayout,
    hasVis: layout.hasVis,
    layoutInGame: layout.layoutInGame,
    visInGame: layout.visInGame,
    warnings: layout.warnings,
    isCompanionRim: isCompanionRimFilename(filename),
  };
}

/** Desktop app only: the companions next to an archive on disk. */
export async function readCompanions(primaryPath: string): Promise<NamedArchive[]> {
  const fs = await import("fs");
  const path = await import("path");
  const found: NamedArchive[] = [];
  for (const name of companionFilenames(primaryPath)) {
    try {
      found.push({ name, buffer: new Uint8Array(await fs.promises.readFile(path.join(path.dirname(primaryPath), name))) });
    } catch {
      // Not every module has one.
    }
  }
  return found;
}

async function defaultExists(path: string): Promise<boolean> {
  const { ProjectFileSystem } = await import("@apps/forge/ProjectFileSystem");
  return ProjectFileSystem.exists(path);
}

async function defaultWriteFile(path: string, data: Uint8Array): Promise<boolean> {
  const { ProjectFileSystem } = await import("@apps/forge/ProjectFileSystem");
  return ProjectFileSystem.writeFile(path, data);
}

/** The first few names, and how many more there are. */
function someOf(names: string[]): string {
  return names.slice(0, 3).join(", ") + (names.length > 3 ? ` and ${names.length - 3} more` : "");
}

function notWrittenReason(failed: string[], total: number): string {
  return `${failed.length} of the module's ${total} files could not be written to the project: ${someOf(failed)}. Check that the disk has room and that no other program has them open, then import again.`;
}

export async function importModuleArchive(
  options: ImportModuleArchiveOptions,
): Promise<ImportModuleArchiveResult> {
  const filename = basenameNoDir(options.filename);
  const exists = options.exists || defaultExists;
  const writeFile = options.writeFile || defaultWriteFile;

  const leftOut: string[] = [];
  const primary = await loadModuleArchiveEntries(options.buffer, leftOut);
  const ifo = findModuleIfo(primary);
  const projectHasIfo = await exists("module.ifo");
  const isCompanion = isCompanionRimFilename(filename);

  if (!ifo && !(isCompanion && projectHasIfo)) {
    return {
      ok: false,
      reason: isCompanion
        ? "This companion archive has no module.ifo, and the project does not have one yet."
        : "Archive does not contain module.ifo.",
      written: [],
      hasModuleIfo: false,
      warnings: [],
    };
  }

  const entryArea = ifo ? readEntryArea(ifo) : undefined;

  if (ifo && projectHasIfo && !options.overwriteExisting) {
    const layout = layoutPresenceForEntries(primary, entryArea);
    return {
      ok: false,
      reason: "This project already has a module.ifo. Importing will overwrite the existing module.",
      needsOverwrite: true,
      written: [],
      hasModuleIfo: true,
      entryArea,
      hasLayout: layout.hasLayout,
      hasVis: layout.hasVis,
      layoutInGame: layout.layoutInGame,
      visInGame: layout.visInGame,
      warnings: layout.warnings,
    };
  }

  const merged = [...primary];
  for (const companion of options.companions ?? []) {
    merged.push(...await loadModuleArchiveEntries(companion, leftOut));
  }

  const layout = layoutPresenceForEntries(merged, entryArea);
  if (leftOut.length) {
    layout.warnings.push(`${leftOut.length} of the archive's files left out, as Forge doesn't know their type: ${someOf(leftOut)}.`);
  }

  const written: string[] = [];
  // The last archive wins, as when they were written one after another.
  const files = [...new Map(merged.map((entry) => [entry.filename.toLowerCase(), entry])).values()];
  if (!options.overwriteExisting) {
    const there: string[] = [];
    for (let i = 0; i < files.length; i += WRITES_AT_ONCE) {
      const some = files.slice(i, i + WRITES_AT_ONCE);
      const found = await Promise.all(some.map((entry) => exists(entry.filename)));
      there.push(...some.filter((_, at) => found[at]).map((entry) => entry.filename));
    }
    if (there.length) {
      return {
        ok: false,
        reason: `The project already has ${there.length === 1 ? "one of these files" : `${there.length} of these files`}: ${someOf(there)}. Importing replaces ${there.length === 1 ? "it" : "them"}.`,
        needsOverwrite: true,
        written: [],
        hasModuleIfo: !!ifo || projectHasIfo,
        entryArea,
        hasLayout: layout.hasLayout,
        hasVis: layout.hasVis,
        layoutInGame: layout.layoutInGame,
        visInGame: layout.visInGame,
        warnings: layout.warnings,
      };
    }
  }
  for (let i = 0; i < files.length; i += WRITES_AT_ONCE) {
    const some = files.slice(i, i + WRITES_AT_ONCE);
    const saved = await Promise.all(some.map(async (entry) => {
      try {
        return await writeFile(entry.filename, entry.data);
      } catch (e) {
        console.error("importModuleArchive: could not write", entry.filename, e);
        return false;
      }
    }));
    options.onProgress?.(i + some.length, files.length, some[some.length - 1].filename);
    written.push(...some.filter((_, at) => saved[at]).map((entry) => entry.filename));
  }

  const done = new Set(written);
  const failed = files.map((entry) => entry.filename).filter((name) => !done.has(name));
  return {
    ok: !failed.length,
    reason: failed.length ? notWrittenReason(failed, files.length) : undefined,
    written,
    hasModuleIfo: !!ifo || projectHasIfo,
    entryArea,
    hasLayout: layout.hasLayout,
    hasVis: layout.hasVis,
    layoutInGame: layout.layoutInGame,
    visInGame: layout.visInGame,
    warnings: layout.warnings,
  };
}
