/**
 * Pack a Forge project's loose module files into a playable.mod ERF.
 *
 * @file exportProjectModule.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { ERFObject } from "@core/resource/ERFObject";
import { ResourceTypes } from "@core/resource/ResourceTypes";

const EXCLUDED_EXT = new Set(["nss", "json", "md", "txt", "ts", "tsx", "js", "map", "log"]);
/** Whole archives and what the games read from their own folders, never out of a module. */
const NEVER_IN_MODULE = new Set(["mod", "rim", "erf", "sav", "hak", "nwm", "key", "bif", "tlk", "bik", "mp3"]);
const EXCLUDED_FOLDERS = new Set([".forge", ".git"]);

export interface PackProjectModuleOptions {
  files: string[];
  readFile: (path: string) => Promise<Uint8Array | undefined>;
  overrides?: Record<string, Uint8Array>;
  moduleTag?: string;
  projectName?: string;
}

/** Something in the project that can't go into the module the way it is. */
export interface ModulePackProblem {
  kind: "same-name" | "long-name" | "empty";
  /** The files it is about. For `same-name`, the one that was packed comes first. */
  files: string[];
  /** Name the resource has in the module. */
  packedAs?: string;
}

export interface PackProjectModuleResult {
  ok: boolean;
  reason?: string;
  buffer?: Uint8Array;
  filename: string;
  resourceCount: number;
  erf?: ERFObject;
  problems?: ModulePackProblem[];
}

export interface BuildProjectModuleERFResult {
  ok: boolean;
  reason?: string;
  filename: string;
  resourceCount: number;
  erf?: ERFObject;
  /** Project.nss files that were skipped (preview needs.ncs). */
  skippedNss: string[];
  problems: ModulePackProblem[];
}

const MAX_RESREF = 16;

const sameBytes = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((value, i) => value === b[i]);

/** Say what is wrong with each file, one to a line. */
export function describeModulePackProblems(problems: ModulePackProblem[], most = 10): string {
  const lines = problems.map(({ kind, files, packedAs }) => {
    if (kind === "same-name") {
      return `• ${files.join(" and ")} would all be ${packedAs}. Only ${files[0]} is packed.`;
    }
    if (kind === "long-name") {
      return `• ${files[0]} has more than ${MAX_RESREF} letters in its name. It is packed as ${packedAs}.`;
    }
    return `• ${files[0]} is empty, so it is left out.`;
  });
  const more = lines.length - most;
  return [...lines.slice(0, most), ...(more > 0 ? [`…and ${more} more.`] : [])].join("\n");
}

function basename(filepath: string): string {
  const parts = String(filepath || "").replace(/\\/g, "/").split("/");
  return parts[parts.length - 1] || "";
}

function normalizeRel(filepath: string): string {
  return String(filepath || "").replace(/\\/g, "/").replace(/^\.\//, "");
}

export function modulePackFilename(moduleTag?: string, projectName?: string): string {
  return `${String(moduleTag || projectName || "module").replace(/[^a-z0-9_]/gi, "").slice(0, 16) || "module"}.mod`;
}

export function shouldPackProjectFile(filepath: string): boolean {
  const rel = normalizeRel(filepath);
  if (!rel || rel.endsWith("/")) {
    return false;
  }
  if (rel.split("/").slice(0, -1).some((folder) => EXCLUDED_FOLDERS.has(folder.toLowerCase()))) {
    return false;
  }
  const name = basename(rel);
  const dot = name.lastIndexOf(".");
  if (dot < 0) {
    return false;
  }
  const ext = name.slice(dot + 1).toLowerCase();
  if (EXCLUDED_EXT.has(ext) || NEVER_IN_MODULE.has(ext)) {
    return false;
  }
  return typeof ResourceTypes[ext] === "number";
}

/**
 * Build an in-memory ERF from project files + optional live editor overrides.
 * Used by export and by module editor playable preview.
 */
export async function buildProjectModuleErf(options: PackProjectModuleOptions): Promise<BuildProjectModuleERFResult> {
  const filename = modulePackFilename(options.moduleTag, options.projectName);
  const erf = new ERFObject();
  erf.header.fileType = "MOD ";
  erf.header.fileVersion = "V1.0";
  erf.header.localizedStringSize = 0;

  const packed = new Map<string, { rel: string; resRef: string; resType: number; data: Uint8Array }>();
  const sameName = new Map<string, string[]>();
  const problems: ModulePackProblem[] = [];
  const skippedNss: string[] = [];
  const overrideFiles = Object.keys(options.overrides ?? {});
  // One entry per file, however its path is written.
  const files = Array.from(
    new Map([...overrideFiles, ...options.files].map((path) => [normalizeRel(path).toLowerCase(), path])).values()
  );
  const overrides = new Map<string, Uint8Array>();
  for (const path of overrideFiles) {
    overrides.set(normalizeRel(path).toLowerCase(), options.overrides![path]);
  }
  // An override also stands in for the same resource kept elsewhere in the
  // project, such as an older compiled script beside its source.
  const overridden = new Set([...overrides.keys()].map(basename));

  for (let i = 0; i < files.length; i++) {
    const rel = normalizeRel(files[i]);
    const name = basename(rel);
    const dot = name.lastIndexOf(".");
    const ext = dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
    if (ext === "nss") {
      skippedNss.push(rel);
      continue;
    }
    if (!shouldPackProjectFile(rel)) {
      continue;
    }
    if (!overrides.has(rel.toLowerCase()) && overridden.has(basename(rel).toLowerCase())) {
      continue;
    }
    const resRef = name.slice(0, dot).slice(0, MAX_RESREF);
    const packedAs = `${resRef}.${ext}`.toLowerCase();
    const resType = ResourceTypes[ext];
    const data = overrides.get(rel.toLowerCase()) ?? await options.readFile(rel);
    if (!(data instanceof Uint8Array) || !data.byteLength) {
      problems.push({ kind: "empty", files: [rel] });
      continue;
    }
    if (dot > MAX_RESREF) {
      problems.push({ kind: "long-name", files: [rel], packedAs });
    }
    const other = packed.get(packedAs);
    if (other && !sameBytes(other.data, data)) {
      sameName.set(packedAs, [...(sameName.get(packedAs) ?? [other.rel]), rel]);
    }
    // What the editors hold now goes before what is on disk.
    if (!other || overrides.has(rel.toLowerCase()) || !overrides.has(other.rel.toLowerCase())) {
      packed.set(packedAs, { rel, resRef, resType, data });
    }
  }
  for (const [packedAs, rels] of sameName) {
    const winner = packed.get(packedAs)!.rel;
    problems.unshift({ kind: "same-name", files: [winner, ...rels.filter((rel) => rel !== winner)], packedAs });
  }
  for (const { resRef, resType, data } of packed.values()) {
    erf.addResource(resRef, resType, data);
  }

  // A source whose compiled script was packed is not skipped.
  const packedScripts = new Set(
    files
      .map((f) => basename(normalizeRel(f)).toLowerCase())
      .filter((name) => name.endsWith(".ncs"))
      .map((name) => name.slice(0, -4).slice(0, MAX_RESREF))
  );
  for (let i = skippedNss.length - 1; i >= 0; i--) {
    const resRef = basename(skippedNss[i]).toLowerCase().replace(/\.nss$/, "").slice(0, MAX_RESREF);
    if (packedScripts.has(resRef)) {
      skippedNss.splice(i, 1);
    }
  }

  if (!packed.size) {
    return { ok: false, reason: "No packable module resources found.", filename, resourceCount: 0, skippedNss, problems };
  }

  return {
    ok: true,
    filename,
    resourceCount: packed.size,
    erf,
    skippedNss,
    problems,
  };
}

export async function packProjectModule(options: PackProjectModuleOptions): Promise<PackProjectModuleResult> {
  const built = await buildProjectModuleErf(options);
  if (!built.ok || !built.erf) {
    return {
      ok: false,
      reason: built.reason,
      filename: built.filename,
      resourceCount: 0,
    };
  }

  return {
    ok: true,
    buffer: built.erf.getExportBuffer(),
    filename: built.filename,
    resourceCount: built.resourceCount,
    erf: built.erf,
    problems: built.problems,
  };
}
