/**
 * Where a blueprint (UT*) comes from, and copies of one under a name of its
 * own. A copy is a project blueprint that starts as its source and is then
 * changed freely; the source stays as it is, like a room copy. Which
 * blueprint each copy came from is kept in `.forge/blueprint-sources.json`
 * (not packed into the module).
 *
 * @file blueprintClone.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import * as KotOR from "@apps/forge/KotOR";
import { sanitizeResRef } from "@apps/forge/helpers/resRefName";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";

export type BlueprintExt = "utc" | "utd" | "ute" | "uti" | "utm" | "utp" | "uts" | "utt" | "utw";

/** Where a blueprint is read from: the project, the module being edited, the game, or nowhere. */
export type BlueprintLocation = "project" | "module" | "game" | "missing";

export interface LocatedBlueprint {
  location: BlueprintLocation;
  /** The project path, for a project blueprint. */
  path?: string;
  buffer?: Uint8Array;
}

const RESREF_MAX = 16;
const SOURCES_FILE = ".forge/blueprint-sources.json";
/** Where copies go when their source isn't a project file. */
export const DEFAULT_BLUEPRINT_DIR = "blueprints";

export const BLUEPRINT_EXTS: BlueprintExt[] = ["utc", "utd", "ute", "uti", "utm", "utp", "uts", "utt", "utw"];

export function isBlueprintExt(ext: string): ext is BlueprintExt {
  return (BLUEPRINT_EXTS as string[]).includes(String(ext || "").toLowerCase());
}

function resTypeOf(ext: BlueprintExt): number {
  return (KotOR.ResourceTypes as unknown as Record<string, number>)[ext];
}

/** A name for a new blueprint: lower case letters, digits and underscores, 16 at most. */
export function cleanBlueprintResRef(name: string): string {
  return String(name ?? "").trim().toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, RESREF_MAX);
}

/* ---------------------------------------------------------------- project */

/** The project's files by name (lower case), each with its path. */
export async function projectFileIndex(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ProjectFileSystem.hasRoot()) return out;
  try {
    const files = await ProjectFileSystem.readdir("", { recursive: true });
    for (const file of files) {
      const rel = String(file || "").replace(/\\/g, "/");
      const base = (rel.split("/").pop() || "").toLowerCase();
      if (base && !rel.startsWith(".forge/")) out.set(base, rel);
    }
  } catch {
    // No project to read.
  }
  return out;
}

/* ---------------------------------------------------------------- archives */

interface ArchiveLike {
  group?: string;
  hasResource?: (resRef: string, type: number) => boolean;
  getResourceBufferByResRef?: (resRef: string, type: number) => Promise<Uint8Array>;
}

function loadedArchives(): ArchiveLike[] {
  return [
    ...((KotOR.ERFManager?.ERFs?.values?.() ?? []) as Iterable<ArchiveLike>),
    ...((KotOR.RIMManager?.RIMs?.values?.() ?? []) as Iterable<ArchiveLike>),
  ];
}

function moduleArchiveWith(resref: string, resType: number): ArchiveLike | undefined {
  return loadedArchives().find((archive) => {
    try {
      return archive.group === "Module" && !!archive.hasResource?.(resref, resType);
    } catch {
      return false;
    }
  });
}

interface ArchiveResource { resRef?: string; resType?: number }

/**
 * The blueprints of type `ext` that loaded module archives hold, by name
 * (lower case), each with the modules that hold it.
 */
export function moduleArchiveBlueprints(ext: BlueprintExt): Map<string, string[]> {
  const resType = resTypeOf(ext);
  const out = new Map<string, string[]>();
  const archives: Array<[string, ArchiveLike]> = [
    ...((KotOR.ERFManager?.ERFs?.entries?.() ?? []) as Iterable<[string, ArchiveLike]>),
    ...((KotOR.RIMManager?.RIMs?.entries?.() ?? []) as Iterable<[string, ArchiveLike]>),
  ];
  for (const [name, archive] of archives) {
    if (archive.group !== "Module") continue;
    // A module's archives are its name, its name with _s (blueprints) and _dlg.
    const module = String(name || "").toLowerCase().replace(/_(s|dlg)$/, "");
    // An ERF names its resources in its key list; a RIM in the resources themselves.
    const named = archive as { keyList?: ArchiveResource[]; resources?: ArchiveResource[] };
    const resources = named.keyList?.length ? named.keyList : (named.resources ?? []);
    for (const resource of resources) {
      if (resource?.resType !== resType || !resource.resRef) continue;
      const resref = String(resource.resRef).toLowerCase();
      const modules = out.get(resref) ?? [];
      if (!modules.includes(module)) modules.push(module);
      out.set(resref, modules);
    }
  }
  return out;
}

/** A blueprint's bytes from a loaded module archive, if one holds it. */
export async function readModuleArchiveBlueprint(resref: string, ext: BlueprintExt): Promise<Uint8Array | undefined> {
  const lower = String(resref || "").toLowerCase();
  const resType = resTypeOf(ext);
  const archive = moduleArchiveWith(lower, resType);
  if (!archive?.getResourceBufferByResRef) return undefined;
  try {
    const buffer = await archive.getResourceBufferByResRef(lower, resType);
    return buffer?.byteLength ? buffer : undefined;
  } catch {
    return undefined;
  }
}

/** Whether the game has a blueprint by this name: in its data files or any loaded archive. */
export function gameHasBlueprint(resref: string, ext: BlueprintExt): boolean {
  const lower = String(resref || "").toLowerCase();
  if (!lower) return false;
  const resType = resTypeOf(ext);
  try {
    if (KotOR.KEYManager?.Key?.getFileKey?.(lower, resType)) return true;
  } catch {
    // No game data loaded.
  }
  return loadedArchives().some((archive) => {
    try {
      return !!archive.hasResource?.(lower, resType);
    } catch {
      return false;
    }
  });
}

/* ---------------------------------------------------------------- locate */

/**
 * Find a blueprint the way a placed object reads it: the project's own
 * file first, then the module being edited, then the game.
 */
export async function locateBlueprint(
  resref: string,
  ext: BlueprintExt,
  project?: Map<string, string>,
): Promise<LocatedBlueprint> {
  const lower = String(resref || "").trim().toLowerCase();
  if (!lower) return { location: "missing" };
  const index = project ?? (await projectFileIndex());
  const path = index.get(`${lower}.${ext}`);
  if (path) {
    try {
      const buffer = await ProjectFileSystem.readFile(path);
      if (buffer?.byteLength) return { location: "project", path, buffer };
    } catch {
      // Fall through to the game.
    }
  }
  const resType = resTypeOf(ext);
  const fromModule = await readModuleArchiveBlueprint(lower, ext);
  if (fromModule) return { location: "module", buffer: fromModule };
  try {
    const buffer = await KotOR.ResourceLoader.loadResource(resType, lower);
    if (buffer?.byteLength) return { location: "game", buffer };
  } catch {
    // Not in the game.
  }
  return { location: "missing" };
}

/* ---------------------------------------------------------------- names */

/** The part of a blueprint name copies are named after: its trailing copy number dropped. */
export function blueprintCloneBase(source: string): string {
  const lower = cleanBlueprintResRef(source);
  const base = lower.replace(/_\d{2}$/, "") || lower || "blueprint";
  return base.slice(0, RESREF_MAX - 3).replace(/_+$/, "") || "blueprint";
}

/**
 * A free name for a copy of `source`: its name and the next free number
 * (footlker001 → footlker001_01, c_bantha_01 → c_bantha_02). `taken` holds
 * names already used (lower case); `isTaken` answers for the rest.
 */
export function nextBlueprintName(
  source: string,
  taken: Set<string>,
  isTaken: (name: string) => boolean = () => false,
): string {
  const base = blueprintCloneBase(source);
  for (let n = 1; n <= 99; n++) {
    const name = `${base}_${String(n).padStart(2, "0")}`;
    if (name.length <= RESREF_MAX && !taken.has(name) && !isTaken(name)) return name;
  }
  throw new Error(`No free blueprint name is left for ${base}.`);
}

/** Names a new blueprint of this type can't take: the project's and the game's. */
export async function blueprintNameChecker(ext: BlueprintExt): Promise<(name: string) => boolean> {
  const project = await projectFileIndex();
  return (name: string) => {
    const lower = String(name || "").toLowerCase();
    return project.has(`${lower}.${ext}`) || gameHasBlueprint(lower, ext);
  };
}

/* ---------------------------------------------------------------- sources */

let sourcesCache: { root: unknown; sources: Promise<Map<string, string>> } | undefined;

async function readSources(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  try {
    if (!ProjectFileSystem.hasRoot() || !(await ProjectFileSystem.exists(SOURCES_FILE))) return out;
    const parsed = JSON.parse(new TextDecoder().decode(await ProjectFileSystem.readFile(SOURCES_FILE)));
    for (const [copy, source] of Object.entries(parsed ?? {})) {
      if (typeof source === "string" && source) out.set(copy.toLowerCase(), source.toLowerCase());
    }
  } catch (e) {
    console.warn(`Couldn't read ${SOURCES_FILE}`, e);
  }
  return out;
}

/** The project's blueprint copies (`name.ext`) and the blueprints they came from. */
export async function blueprintSources(): Promise<Map<string, string>> {
  const root = ProjectFileSystem.rootDirectoryHandle ?? ProjectFileSystem.rootDirectoryPath;
  if (!sourcesCache || sourcesCache.root !== root) sourcesCache = { root, sources: readSources() };
  return sourcesCache.sources;
}

/** The blueprint a copy was made from, if it is one. */
export async function blueprintSource(resref: string, ext: BlueprintExt): Promise<string | undefined> {
  const source = (await blueprintSources()).get(`${String(resref || "").toLowerCase()}.${ext}`);
  return source ? source.replace(/\.[^.]+$/, "") : undefined;
}

/** Record that `copy` was made from `source`, traced back to the first blueprint when `source` is itself a copy. */
export async function recordBlueprintSource(copy: string, source: string, ext: BlueprintExt): Promise<void> {
  const sources = await blueprintSources();
  const key = `${copy.toLowerCase()}.${ext}`;
  const from = `${source.toLowerCase()}.${ext}`;
  const root = sources.get(from) ?? from;
  if (key === root || sources.get(key) === root) return;
  sources.set(key, root);
  await writeSources(sources);
}

async function writeSources(sources: Map<string, string>): Promise<void> {
  if (!ProjectFileSystem.hasRoot()) return;
  const json = JSON.stringify(Object.fromEntries([...sources].sort(([a], [b]) => a.localeCompare(b))), null, 2);
  await ProjectFileSystem.writeFile(SOURCES_FILE, new TextEncoder().encode(json));
}

const fileNameOf = (path: string): string => (String(path || "").replace(/\\/g, "/").split("/").pop() || "").toLowerCase();

/** A project file was renamed: what is recorded of it, and of its copies, follows. */
export async function renameBlueprintSource(from: string, to: string): Promise<void> {
  const [old, next] = [fileNameOf(from), fileNameOf(to)];
  if (old === next || !isBlueprintExt(old.split(".").pop() ?? "")) return;
  const sources = await blueprintSources();
  const source = sources.get(old);
  let changed = sources.delete(old);
  const ext = old.split(".").pop() as BlueprintExt;
  // A file that is no longer this type of blueprint isn't a copy of one, nor the source of any.
  const sameType = next.endsWith(`.${ext}`);
  if (source && sameType) sources.set(next, source);
  // Copies made from it still are, unless the old name is also a blueprint of the game's.
  if (sameType && !gameHasBlueprint(old.slice(0, old.lastIndexOf(".")), ext)) {
    for (const [copy, from] of sources) {
      if (from !== old) continue;
      sources.set(copy, next);
      changed = true;
    }
  }
  if (changed) await writeSources(sources);
}

/** Project files were deleted: forget what they were copies of. Returns what was forgotten. */
export async function forgetBlueprintSources(paths: string[]): Promise<Map<string, string>> {
  const sources = await blueprintSources();
  const forgotten = new Map<string, string>();
  for (const name of paths.map(fileNameOf)) {
    const source = sources.get(name);
    if (!source) continue;
    forgotten.set(name, source);
    sources.delete(name);
  }
  if (forgotten.size) await writeSources(sources);
  return forgotten;
}

/** Put back what {@link forgetBlueprintSources} took. */
export async function restoreBlueprintSources(forgotten: Map<string, string>): Promise<void> {
  if (!forgotten.size) return;
  const sources = await blueprintSources();
  forgotten.forEach((source, copy) => sources.set(copy, source));
  await writeSources(sources);
}

/* ---------------------------------------------------------------- clone */

/** The field a blueprint names itself in: stores have their own. */
const nameFieldOf = (gff: KotOR.GFFObject): string => (/^UTM/i.test(gff.FileType) ? "ResRef" : "TemplateResRef");

function setStringField(gff: KotOR.GFFObject, label: string, type: number, value: string, addIfMissing: boolean): void {
  const root = gff.RootNode;
  if (root.hasField(label)) {
    root.getFieldByLabel(label).setValue(value);
  } else if (addIfMissing) {
    root.addField(new KotOR.GFFField(type, label, value));
  }
}

/**
 * The source blueprint's data as a copy named `resref`: the name it holds
 * is the new one, and so is its tag (a copy that kept the source's tag
 * would share it with every object of the source).
 */
export function cloneBlueprintBuffer(buffer: Uint8Array, resref: string): Uint8Array {
  const gff = new KotOR.GFFObject(buffer);
  setStringField(gff, nameFieldOf(gff), KotOR.GFFDataType.RESREF, resref, true);
  setStringField(gff, "Tag", KotOR.GFFDataType.CEXOSTRING, resref, false);
  return gff.getExportBuffer();
}

export interface ClonedBlueprint {
  resref: string;
  ext: BlueprintExt;
  path: string;
}

/**
 * Copy blueprint `source` into the project as `resref`: beside the source
 * when that's a project file, else in the project's blueprint folder.
 */
export async function cloneBlueprint(source: string, ext: BlueprintExt, resref: string): Promise<ClonedBlueprint> {
  if (!ProjectFileSystem.hasRoot()) {
    throw new Error("Open a project first: copies are saved into it.");
  }
  const name = cleanBlueprintResRef(resref);
  if (!name) throw new Error("A blueprint needs a name of letters, digits and underscores.");
  const taken = await blueprintNameChecker(ext);
  if (taken(name)) throw new Error(`There's already a blueprint named ${name}.${ext}.`);
  const project = await projectFileIndex();
  const located = await locateBlueprint(source, ext, project);
  if (!located.buffer) throw new Error(`There's no blueprint named ${source}.${ext} to copy.`);
  const dir = located.path?.includes("/") ? located.path.slice(0, located.path.lastIndexOf("/")) : (located.path ? "" : DEFAULT_BLUEPRINT_DIR);
  if (dir) await ProjectFileSystem.mkdir(dir, { recursive: true });
  const path = dir ? `${dir}/${name}.${ext}` : `${name}.${ext}`;
  const ok = await ProjectFileSystem.writeFile(path, cloneBlueprintBuffer(located.buffer, name));
  if (!ok) throw new Error(`Couldn't write ${path} into the project.`);
  await recordBlueprintSource(name, source, ext);
  return { resref: name, ext, path };
}

/**
 * Copy a blueprint from a module archive (or the game) into the project
 * under its own name, so it ships with the module. The game reads a
 * module's own blueprints from its .mod alone, so one read from another
 * module's archive while editing is missing in game unless it's copied in.
 */
export async function copyBlueprintIntoProject(resref: string, ext: BlueprintExt): Promise<string> {
  if (!ProjectFileSystem.hasRoot()) {
    throw new Error("Open a project first.");
  }
  const lower = sanitizeResRef(resref.trim());
  const located = await locateBlueprint(lower, ext);
  if (located.location === "project" && located.path) return located.path;
  if (!located.buffer) throw new Error(`There's no blueprint named ${lower}.${ext} to copy.`);
  await ProjectFileSystem.mkdir(DEFAULT_BLUEPRINT_DIR, { recursive: true });
  const path = `${DEFAULT_BLUEPRINT_DIR}/${lower}.${ext}`;
  if (!(await ProjectFileSystem.writeFile(path, located.buffer))) {
    throw new Error(`Couldn't write ${path} into the project.`);
  }
  return path;
}

/* ---------------------------------------------------------------- reset */

/** What a copy keeps as its own when its other fields go back to its source's. */
const CLONE_OWN_FIELDS = new Set(["TemplateResRef", "ResRef", "Tag"]);

/**
 * Put fields of copy `resref` back to its source's values, in the copy's
 * project file. `labels` names the fields; without it, every field that
 * differs except the copy's own name and tag. Returns the fields reset.
 */
export async function resetBlueprintFields(resref: string, ext: BlueprintExt, labels?: string[]): Promise<string[]> {
  const located = await locateBlueprint(resref, ext);
  if (located.location !== "project" || !located.path || !located.buffer) {
    throw new Error(`${resref}.${ext} isn't a project blueprint.`);
  }
  const source = await blueprintSource(resref, ext);
  if (!source) throw new Error(`${resref}.${ext} wasn't cloned from another blueprint.`);
  const original = await locateBlueprint(source, ext);
  if (!original.buffer) throw new Error(`Couldn't read ${source}.${ext}, the blueprint ${resref} was cloned from.`);

  const copy = new KotOR.GFFObject(located.buffer);
  const base = new KotOR.GFFObject(original.buffer);
  const differs = (label: string): boolean => {
    const a = copy.RootNode.getFieldByLabel(label);
    const b = base.RootNode.getFieldByLabel(label);
    if (!a || !b) return !!a !== !!b;
    return JSON.stringify(a.toJSON()) !== JSON.stringify(b.toJSON());
  };
  const all = new Set([
    ...copy.RootNode.getFields().map((field) => field.getLabel()),
    ...base.RootNode.getFields().map((field) => field.getLabel()),
  ]);
  const wanted = (labels ?? [...all].filter((label) => !CLONE_OWN_FIELDS.has(label)))
    .filter((label) => label !== "TemplateResRef" && label !== "ResRef" && differs(label));
  if (!wanted.length) return [];

  for (const label of wanted) {
    copy.RootNode.removeFieldByLabel(label);
    const field = base.RootNode.getFieldByLabel(label);
    if (field) copy.RootNode.addField(field);
  }
  if (!(await ProjectFileSystem.writeFile(located.path, copy.getExportBuffer()))) {
    throw new Error(`Couldn't write ${located.path}.`);
  }
  return wanted;
}
