import * as path from "path";
import * as KotOR from "@apps/forge/KotOR";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { NWScriptCompiler } from "@core/nwscript/compiler/NWScriptCompiler";
import {
  DEFAULT_NWSCRIPT_COMPILE_TARGET,
  type NWScriptCompileTarget,
} from "@core/nwscript/compiler/NWScriptCompileTarget";
import {
  COMPILED_DIR,
  compiledNcsPathForProjectNss,
  normalizeProjectRelativePath,
} from "@apps/forge/helpers/forgeNcsCompilePaths";
import { collectNssIncludeResrefs, normalizeNssIncludeResref } from "@apps/forge/helpers/nssIncludeResref";
import { decodeGameText, encodeGameText } from "@apps/forge/helpers/gameText";
import {
  describeNssProblem,
  hasNssEntryPoint,
  locateNssProblems,
  locateNssSites,
  mergeNssSource,
  type NssProblem,
  type NssSites,
} from "@apps/forge/helpers/nssSource";
import { unsavedTabBuffers } from "@apps/forge/helpers/unsavedTabBuffers";

export {
  COMPILED_DIR,
  GAME_OVERRIDE_DIR,
  compiledNcsOverrideRelativePath,
  compiledNcsPathForProjectNss,
  normalizeProjectRelativePath,
} from "@apps/forge/helpers/forgeNcsCompilePaths";

export { collectNssIncludeResrefs, normalizeNssIncludeResref } from "@apps/forge/helpers/nssIncludeResref";

/** Compile target of the open project (retail when no project is open). */
export function getForgeScriptCompileTarget(): NWScriptCompileTarget {
  return ForgeState.project?.scriptCompileTarget ?? DEFAULT_NWSCRIPT_COMPILE_TARGET;
}

function decodeNssBuffer(buffer?: Uint8Array | null): string | undefined {
  if (!buffer || !buffer.length) return undefined;
  return decodeGameText(buffer);
}

function findNssKeyEntry(resref: string) {
  const keyTable = KotOR.KEYManager?.Key;
  if (!keyTable) return undefined;
  const nssType = KotOR.ResourceTypes.nss;
  const lowered = resref.toLowerCase();
  return (
    keyTable.getFileKey(resref, nssType)
    ?? keyTable.getFileKey(lowered, nssType)
    ?? keyTable.keys?.find((key: { resRef?: string; resType?: number }) => {
      return key.resType === nssType && String(key.resRef || "").trim().toLowerCase() === lowered;
    })
  );
}

function nssSourceFromOpenTabs(resref: string): string | undefined {
  const tabs = ForgeState.tabManager?.tabs || [];
  for (const tab of tabs) {
    const file = (tab as any)?.file;
    if (!file) continue;
    const ext = String(file.ext || "nss").toLowerCase();
    if (ext !== "nss") continue;
    if (String(file.resref || "").toLowerCase() !== resref) continue;
    const text = (tab as any).editor?.getModel?.()?.getValue?.() ?? (tab as any).code;
    if (typeof text === "string" && text.length) return text;
  }
  return undefined;
}

async function nssBufferFromProject(
  resref: string,
  projectIndex?: Map<string, string>,
): Promise<Uint8Array | undefined> {
  if (!ProjectFileSystem.hasRoot()) {
    return undefined;
  }
  const index = projectIndex ?? await indexProjectNssFiles();
  const rel = index.get(resref);
  if (!rel) return undefined;
  try {
    const buffer = await ProjectFileSystem.readFile(rel);
    return buffer?.length ? buffer : undefined;
  } catch {
    return undefined;
  }
}

async function indexProjectNssFiles(): Promise<Map<string, string>> {
  const index = new Map<string, string>();
  if (!ProjectFileSystem.hasRoot()) {
    return index;
  }
  let entries: string[] = [];
  try {
    entries = await ProjectFileSystem.readdir("", { recursive: true });
  } catch {
    return index;
  }
  for (const entry of entries) {
    const posix = String(entry || "").replace(/\\/g, "/");
    const base = posix.split("/").pop() || "";
    if (!base.toLowerCase().endsWith(".nss")) continue;
    const resref = normalizeNssIncludeResref(base);
    if (resref && !index.has(resref)) index.set(resref, entry);
  }
  return index;
}

async function nssBufferFromOverride(resref: string): Promise<Uint8Array | undefined> {
  const filepath = path.join("Override", `${resref}.nss`);
  try {
    if (!(await KotOR.GameFileSystem.exists(filepath))) return undefined;
    const buffer = await KotOR.GameFileSystem.readFile(filepath);
    return buffer?.length ? buffer : undefined;
  } catch {
    return undefined;
  }
}

async function nssBufferFromArchives(resref: string): Promise<Uint8Array | undefined> {
  try {
    const fromLoader = await KotOR.ResourceLoader.loadResource(KotOR.ResourceTypes.nss, resref);
    if (fromLoader?.length) return fromLoader;
  } catch {
    // KEY lookups are case-sensitive; fall through to a case-insensitive BIF index scan.
  }

  const key = findNssKeyEntry(resref);
  if (!key) return undefined;
  try {
    const buffer = await KotOR.KEYManager.Key.getFileBuffer(key);
    return buffer?.length ? buffer : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Load an NSS buffer: open editor, project, Override, then KEY/BIF archives.
 */
export async function loadNssSourceBuffer(
  resref: string,
  projectIndex?: Map<string, string>,
): Promise<Uint8Array | undefined> {
  const normalized = normalizeNssIncludeResref(resref);
  if (!normalized) return undefined;

  const fromTab = nssSourceFromOpenTabs(normalized);
  if (fromTab != null) return encodeGameText(fromTab);

  const fromProject = await nssBufferFromProject(normalized, projectIndex);
  return fromProject ?? loadGameNssSource(normalized);
}

/** The game's own source for a script: Override, then the archives. */
export async function loadGameNssSource(normalized: string): Promise<Uint8Array | undefined> {
  const fromOverride = await nssBufferFromOverride(normalized);
  if (fromOverride) return fromOverride;

  if (normalized === "nwscript" && ForgeState.nwscript_nss?.length) {
    return ForgeState.nwscript_nss;
  }

  return nssBufferFromArchives(normalized);
}

/**
 * Include sources already read, so checking a script as it is typed, or
 * compiling many, doesn't read them again each time. What an open tab holds is
 * never kept here: it is asked for every time.
 */
export class NssIncludeCache {
  private sources = new Map<string, Promise<string | undefined>>();
  private projectIndex?: Promise<Map<string, string>>;

  clear(): void {
    this.sources.clear();
    this.projectIndex = undefined;
  }

  async read(resref: string): Promise<string | undefined> {
    const open = nssSourceFromOpenTabs(resref);
    if (open != null) return open;
    let source = this.sources.get(resref);
    if (!source) {
      this.projectIndex ??= indexProjectNssFiles();
      source = this.projectIndex
        .then((index) => loadNssSourceBuffer(resref, index))
        .then(decodeNssBuffer);
      this.sources.set(resref, source);
    }
    return source;
  }
}

/**
 * Every include the code reaches, directly or through another, from open
 * tabs, project / Override first, KEY/BIF archives as fallback.
 */
export async function resolveIncludesForNss(
  code: string,
  cache: NssIncludeCache = new NssIncludeCache()
): Promise<Map<string, string>> {
  const resolved = new Map<string, string>();
  const visited = new Set<string>();

  const loadIncludesOf = async (source: string) => {
    for (const resref of collectNssIncludeResrefs(source)) {
      if (visited.has(resref)) continue;
      visited.add(resref);
      const include = await cache.read(resref);
      if (include == null) continue;
      resolved.set(resref, include);
      await loadIncludesOf(include);
    }
  };
  await loadIncludesOf(code);
  return resolved;
}

export type CompileNSSSourceResult = {
  ok: boolean;
  ncs?: Uint8Array;
  problems: NssProblem[];
  /** There is no main() or StartingConditional(), so there is nothing to run. */
  includeOnly?: boolean;
  /** When asked for. */
  sites?: NssSites;
};

/** Parse + compile NSS source using shared Forge NWScript pipeline (same as editor).
 * Compiler and include resolution never throw: failures are surfaced in `problems` so bulk runs can continue.
 */
export async function compileNssSource(
  rootSource: string,
  options: { includes?: NssIncludeCache; target?: NWScriptCompileTarget; sites?: boolean } = {}
): Promise<CompileNSSSourceResult> {
  const target = options.target ?? getForgeScriptCompileTarget();
  try {
    const includeMap = await resolveIncludesForNss(rootSource, options.includes);
    const merged = mergeNssSource(includeMap, rootSource);
    if (!hasNssEntryPoint(merged.code)) {
      return {
        ok: false,
        includeOnly: true,
        problems: [{ message: "There is no main() or StartingConditional() to compile. Scripts like this are for others to #include." }],
      };
    }
    const parser = ForgeState.nwScriptParser;
    parser.target = target;
    parser.parseScript(merged.code);
    if (parser.errors.length) {
      return { ok: false, problems: locateNssProblems(merged, parser.errors) };
    }

    const nwScriptCompiler = new NWScriptCompiler(parser.program as any, { target });
    const buffer = nwScriptCompiler.compile();
    if (nwScriptCompiler.errors.length) {
      return { ok: false, problems: locateNssProblems(merged, nwScriptCompiler.errors) };
    }
    if (!buffer) {
      return { ok: false, problems: [{ message: "The compiler produced nothing." }] };
    }
    return {
      ok: true, ncs: buffer, problems: [],
      ...(options.sites ? { sites: locateNssSites(merged, nwScriptCompiler.sites) } : {}),
    };
  } catch (e: any) {
    return { ok: false, problems: [{ message: e?.message ?? String(e) }] };
  }
}

export interface BulkProjectNSSFailure {
  relativePath: string;
  messages: string[];
}

export interface BulkProjectNSSCompileOutcome {
  total: number;
  succeeded: number;
  failed: number;
  abortedReason?: string;
  failures: BulkProjectNSSFailure[];
  written: string[];
  /** Scripts with nothing to run, which are only there to be included. Not in `total`. */
  includeOnly: string[];
}

function basenameLower(p: string): string {
  return path.posix.basename(normalizeProjectRelativePath(p)).toLowerCase();
}

/** True if bulk should compile this NSS (mirror external bulk_compile.bat skips). */
export function shouldBulkCompileProjectNssPath(projectRelPath: string): boolean {
  const norm = normalizeProjectRelativePath(projectRelPath);
  const firstSeg = norm.split("/").filter(Boolean)[0] ?? "";
  if (firstSeg.toLowerCase() === COMPILED_DIR) return false;

  const ext = path.posix.extname(norm).toLowerCase();
  if (ext !== ".nss") return false;

  const base = basenameLower(norm);
  if (base === "nwscript.nss") return false;

  return true;
}

async function mkdirParentOfProjectRelativeFile(projectRelTargetPath: string): Promise<boolean> {
  const norm = normalizeProjectRelativePath(projectRelTargetPath);
  const dirOnly = path.posix.dirname(norm);
  if (!dirOnly || dirOnly === ".") return true;
  const nativeDir = dirOnly.split("/").join(path.sep);
  return ProjectFileSystem.mkdir(nativeDir, { recursive: true });
}

export interface BulkCompileOptions {
  /** Source to compile in place of what is on disk, by project path. */
  sources?: Record<string, Uint8Array>;
  /** Take each compiled script here instead of writing it to the project. */
  onCompiled?: (relativePath: string, ncs: Uint8Array) => void;
}

/** Recursively enumerate `.nss`, compile with `{COMPILED_DIR}/` mirrored output. */
export async function compileAllNssInProject(options: BulkCompileOptions = {}): Promise<BulkProjectNSSCompileOutcome> {
  const sources = new Map(
    Object.entries(options.sources ?? {}).map(([rel, data]) => [rel.toLowerCase(), data])
  );
  if (!ProjectFileSystem.hasRoot()) {
    return {
      total: 0,
      succeeded: 0,
      failed: 0,
      abortedReason: "No project folder is open.",
      failures: [],
      written: [],
      includeOnly: [],
    };
  }

  let allPaths: string[];
  try {
    allPaths = await ProjectFileSystem.readdir("", { recursive: true });
  } catch (e: any) {
    return {
      total: 0,
      succeeded: 0,
      failed: 0,
      abortedReason: e?.message || "Failed to list project files.",
      failures: [],
      written: [],
      includeOnly: [],
    };
  }

  const nssPaths = [...new Set(allPaths.map(normalizeProjectRelativePath))].filter((p) =>
    shouldBulkCompileProjectNssPath(p)
  );
  nssPaths.sort();

  const failures: BulkProjectNSSFailure[] = [];
  const written: string[] = [];
  const includeOnly: string[] = [];
  const includes = new NssIncludeCache();
  let succeeded = 0;

  for (const relPath of nssPaths) {
    try {
      let raw: Uint8Array | undefined;
      try {
        raw = sources.get(relPath.toLowerCase()) ?? await ProjectFileSystem.readFile(relPath);
      } catch {
        failures.push({
          relativePath: relPath,
          messages: ["Could not read file."],
        });
        continue;
      }
      if (!raw) {
        failures.push({ relativePath: relPath, messages: ["Could not read file."] });
        continue;
      }

      const rootSource = decodeGameText(raw);
      const result = await compileNssSource(rootSource, { includes });

      if (result.includeOnly) {
        includeOnly.push(relPath);
        continue;
      }
      if (!result.ok || !result.ncs) {
        failures.push({ relativePath: relPath, messages: result.problems.map(describeNssProblem) });
        continue;
      }

      const outRel = compiledNcsPathForProjectNss(relPath);
      if (options.onCompiled) {
        options.onCompiled(outRel, result.ncs);
        succeeded++;
        continue;
      }
      const mk = await mkdirParentOfProjectRelativeFile(outRel);
      if (!mk) {
        failures.push({
          relativePath: relPath,
          messages: [`Could not create output directory for ${outRel}`],
        });
        continue;
      }

      try {
        const okWrite = await ProjectFileSystem.writeFile(outRel, result.ncs);
        if (!okWrite) {
          failures.push({ relativePath: relPath, messages: [`Failed writing ${outRel}`] });
          continue;
        }
      } catch (we: any) {
        failures.push({
          relativePath: relPath,
          messages: [we?.message ? `Write failed: ${we.message}` : "Write failed."],
        });
        continue;
      }

      written.push(outRel);
      succeeded++;
    } catch (iterationErr: any) {
      failures.push({
        relativePath: relPath,
        messages: [iterationErr?.message ?? String(iterationErr)],
      });
    }
  }

  return {
    total: nssPaths.length - includeOnly.length,
    succeeded,
    failed: failures.length,
    failures,
    written,
    includeOnly,
  };
}

/**
 * Compile every project `.nss` for a module build, as the open tabs have them
 * now. Nothing is saved: `overrides` holds the unsaved files and the compiled
 * scripts, to pack in place of the ones on disk. Returns ok only when nothing
 * failed.
 */
export async function compileAllNssBeforeModulePack(): Promise<{
  ok: boolean;
  outcome: BulkProjectNSSCompileOutcome;
  overrides: Record<string, Uint8Array>;
}> {
  const projectFiles = ProjectFileSystem.hasRoot()
    ? await ProjectFileSystem.readdir("", { recursive: true })
    : [];
  const unsaved = await unsavedTabBuffers(projectFiles);
  const compiled: Record<string, Uint8Array> = {};
  const outcome = await compileAllNssInProject({
    sources: unsaved,
    onCompiled: (rel, ncs) => { compiled[rel] = ncs; },
  });
  const ok = !outcome.abortedReason && outcome.failed === 0;
  return { ok, outcome, overrides: { ...unsaved, ...compiled } };
}

/** Summarize a bulk compile failure for alerts / preview progress. */
export function formatBulkNssCompileFailure(outcome: BulkProjectNSSCompileOutcome): string {
  if (outcome.abortedReason) {
    return outcome.abortedReason;
  }
  if (outcome.failed <= 0) {
    return "Script compilation failed.";
  }
  const sample = outcome.failures
    .slice(0, 3)
    .map((f) => `${f.relativePath}: ${f.messages[0] || "error"}`)
    .join("\n");
  const more = outcome.failed > 3 ? `\n…and ${outcome.failed - 3} more` : "";
  return `Script compile failed (${outcome.failed} of ${outcome.total}).\n${sample}${more}`;
}
