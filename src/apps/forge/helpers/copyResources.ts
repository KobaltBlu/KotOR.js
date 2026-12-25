/**
 * Copy game files, as listed in the game explorer, into the open project or
 * the game's Override folder.
 *
 * @file copyResources.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import * as KotOR from "@apps/forge/KotOR";
import { EditorFile } from "@apps/forge/EditorFile";
import { FileTypeManager } from "@apps/forge/FileTypeManager";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { ArchiveReadCache, createProgressModal, createThrottledProgress } from "@apps/forge/helpers/AssetExtraction";
import { askConfirm, askSaveChanges, notifyError, notifySuccess } from "@apps/forge/messages/ForgeMessages";
import { projectFileIndex } from "@apps/forge/module-editor/blueprints/blueprintClone";
import { projectPlaceFor } from "@apps/forge/helpers/projectPlace";

export interface GameResource {
  /** File name with its extension. */
  name: string;
  /** Reference to its bytes, as an explorer node holds it. */
  path: string;
  /** Goes along when it is there, and is not missed when it isn't. */
  optional?: boolean;
}

export type CopyDestination = "project" | "override";

/** Above this many files, ask before copying. */
const MANY_FILES = 50;

/** File that goes with one of the given extension: a model's MDX, a texture's TXI. */
const COMPANION_EXT: Record<string, string> = { mdl: "mdx", mdx: "mdl", tga: "txi" };

const splitName = (name: string): [string, string] => {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? [name, ""] : [name.slice(0, dot), name.slice(dot + 1).toLowerCase()];
};

/** The resources with their companion files added, each name once. The game reads names without their folders. */
export function withCompanions(resources: GameResource[]): GameResource[] {
  const byName = new Map<string, GameResource>();
  const add = (resource: GameResource) => {
    const key = resource.name.toLowerCase();
    const had = byName.get(key);
    if (!had || (had.optional && !resource.optional)) byName.set(key, resource);
  };
  for (const resource of resources) {
    add(resource);
    const [stem, ext] = splitName(resource.name);
    const other = COMPANION_EXT[ext];
    if (!other) continue;
    const path = /[?&]restype=/i.test(resource.path)
      ? resource.path.replace(/([?&]restype=)[^&]*/i, `$1${other}`)
      : resource.path.replace(/\.[^./?]+$/, `.${other}`);
    add({ name: `${stem}.${other}`, path, optional: true });
  }
  return [...byName.values()];
}

interface Target {
  /** Where a file of this name goes, and whether one is there already. */
  place(name: string): Promise<{ path: string; exists: boolean }>;
  write(path: string, data: Uint8Array): Promise<boolean>;
  label: string;
}

async function projectTarget(): Promise<Target> {
  const index = await projectFileIndex();
  return {
    label: "the project",
    place: (name) => projectPlaceFor(name, index),
    async write(path, data) {
      const dir = path.slice(0, Math.max(0, path.lastIndexOf("/")));
      if (dir) await ProjectFileSystem.mkdir(dir, { recursive: true });
      return ProjectFileSystem.writeFile(path, data);
    },
  };
}

async function overrideTarget(): Promise<Target> {
  let existing = new Map<string, string>();
  if (await KotOR.GameFileSystem.exists("Override").catch(() => false)) {
    const files = await KotOR.GameFileSystem.readdir("Override", { recursive: false });
    existing = new Map(files.map((file: string) => {
      const name = String(file).replace(/\\/g, "/").split("/").pop() || "";
      return [name.toLowerCase(), `Override/${name}`];
    }));
  }
  return {
    label: "Override",
    async place(name) {
      const path = existing.get(name.toLowerCase());
      return { path: path ?? `Override/${name}`, exists: !!path };
    },
    async write(path, data) {
      await KotOR.GameFileSystem.mkdir("Override", { recursive: true });
      const ok = await KotOR.GameFileSystem.writeFile(path, data);
      if (ok) {
        // The running game data has to find the new file, as it would after a restart.
        const [resref, ext] = splitName(path.split("/").pop() as string);
        const type = (KotOR.ResourceTypes as unknown as Record<string, number>)[ext];
        if (typeof type === "number") KotOR.ResourceLoader.registerOverrideFile(type, resref.toLowerCase(), path);
      }
      return ok;
    },
  };
}

function openCopy(path: string, destination: CopyDestination): void {
  const inProject = destination === "project";
  FileTypeManager.onOpenResource(new EditorFile({
    path: inProject ? EditorFile.referenceURIForProjectRelative(path) : EditorFile.referenceURIForGameRelative(path),
    useProjectFileSystem: inProject,
    useGameFileSystem: !inProject,
  }));
}

/**
 * Copy resources, asking first when files would be replaced or there are many.
 * Returns the paths written.
 */
export async function copyResources(resources: GameResource[], destination: CopyDestination): Promise<string[]> {
  if (!resources.length) {
    notifyError("There are no files here to copy.");
    return [];
  }
  if (destination === "project" && !ProjectFileSystem.hasRoot()) {
    notifyError("Open a project first: the files are copied into it.");
    return [];
  }
  const target = destination === "project" ? await projectTarget() : await overrideTarget();
  const wanted = resources.filter((resource) => !resource.optional).length;
  if (wanted > MANY_FILES && !(await askConfirm({
    title: `Copy ${wanted.toLocaleString()} files to ${target.label}?`,
    message: "They are copied into one folder, without the folders they are listed in.",
    confirmLabel: "Copy",
  }))) {
    return [];
  }

  let queue: Array<GameResource & { target: string; exists: boolean }> = [];
  for (const resource of resources) {
    const { path, exists } = await target.place(resource.name);
    queue.push({ ...resource, target: path, exists });
  }
  const replaced = queue.filter((entry) => entry.exists);
  if (replaced.length) {
    const names = replaced.slice(0, 8).map((entry) => entry.name).join("\n");
    const more = replaced.length > 8 ? `\nand ${replaced.length - 8} more` : "";
    const title = replaced.length === 1
      ? `Overwrite ${replaced[0].name} in ${target.label}?`
      : `Overwrite ${replaced.length} files in ${target.label}?`;
    if (replaced.length === queue.length) {
      const message = replaced.length === 1 ? "The copy there now is lost." : `The copies there now are lost.\n\n${names}${more}`;
      if (!(await askConfirm({ title, message, confirmLabel: "Overwrite", danger: true }))) return [];
    } else {
      const answer = await askSaveChanges({
        title,
        message: `These are already there:\n\n${names}${more}`,
        saveLabel: "Keep Those, Copy the Rest",
        discardLabel: "Overwrite",
      });
      if (answer === "cancel") return [];
      if (answer === "save") queue = queue.filter((entry) => !entry.exists);
    }
  }

  const written: string[] = [];
  const failed: string[] = [];
  const cache = new ArchiveReadCache();
  const modal = queue.length > 10 ? createProgressModal() : undefined;
  const progress = createThrottledProgress(modal ? (current, total, text) => modal.setProgress(current, total, text) : undefined);
  try {
    for (const [i, entry] of queue.entries()) {
      progress(i + 1, queue.length, `Copying ${entry.name}`);
      try {
        const data = await cache.read(entry.path);
        if (!data?.length) {
          if (!entry.optional) failed.push(entry.name);
          continue;
        }
        if (await target.write(entry.target, data)) written.push(entry.target);
        else failed.push(entry.name);
      } catch (e) {
        if (entry.optional) continue;
        console.error("copyResources", entry.name, e);
        failed.push(entry.name);
      }
    }
  } finally {
    progress.flush();
    modal?.close();
    await cache.dispose();
  }

  if (failed.length) {
    notifyError(failed.length === 1
      ? `${failed[0]} could not be copied to ${target.label}.`
      : `${failed.length} files could not be copied to ${target.label}: ${failed.slice(0, 5).join(", ")}${failed.length > 5 ? "…" : ""}`);
  }
  if (written.length) {
    const main = written.find((path) => path.toLowerCase().endsWith(`/${queue[0].name}`.toLowerCase()) || path.toLowerCase() === queue[0].name.toLowerCase()) ?? written[0];
    notifySuccess(
      wanted === 1 ? `Copied ${resources[0].name} to ${destination === "project" ? `the project (${main})` : "Override"}.` : `Copied ${written.length} files to ${target.label}.`,
      wanted === 1 ? { label: "Open", run: () => openCopy(main, destination) } : undefined,
    );
  }
  return written;
}
