/**
 * What the project explorer does to files: import, duplicate, move, and
 * delete with a way back.
 *
 * @file projectFileActions.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { EditorFile } from "@apps/forge/EditorFile";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { editorFileProjectRelativePath, remapProjectRelativeAfterRename } from "@apps/forge/helpers/editorFileProjectPath";
import { joinProjectRel, sanitizeProjectEntryName } from "@apps/forge/helpers/projectExplorerActions";
import { retargetOpenProjectEditors } from "@apps/forge/helpers/retargetProjectTabs";
import { askConfirm, askSaveChanges, notifyError, notifySuccess } from "@apps/forge/messages/ForgeMessages";
import { ForgeState } from "@apps/forge/states/ForgeState";
import type { TabState } from "@apps/forge/states/tabs/TabState";

/** The game reads names of up to this many letters. */
const RESREF_MAX = 16;

const slashes = (path: string) => String(path || "").replace(/\\/g, "/");

/** A free name for a copy: the same with a number, still short enough for the game when the original is. */
export function duplicateName(name: string, taken: (name: string) => boolean): string {
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  const base = stem.replace(/_\d+$/, "");
  const max = stem.length <= RESREF_MAX ? RESREF_MAX : Infinity;
  for (let n = 2; ; n++) {
    const suffix = `_${n}`;
    const candidate = `${base.slice(0, max - suffix.length)}${suffix}${ext}`;
    if (!taken(candidate.toLowerCase())) return candidate;
  }
}

/** The names in a project folder, in lower case. */
export async function namesIn(dir: string): Promise<Set<string>> {
  const read = (list_dirs: boolean) =>
    ProjectFileSystem.readdir(dir, { recursive: false, list_dirs }).catch((): string[] => []);
  const [files, dirs] = await Promise.all([read(false), read(true)]);
  return new Set([...files, ...dirs].map((path) => (slashes(path).split("/").pop() ?? "").toLowerCase()));
}

/** Open tabs on a project file, or on any file in a project folder. */
export function tabsOnProjectPath(rel: string): TabState[] {
  return (ForgeState.tabManager?.tabs ?? []).filter((tab) => {
    const file = tab.file;
    const current = file instanceof EditorFile ? editorFileProjectRelativePath(file) : undefined;
    return !!current && remapProjectRelativeAfterRename(current, rel, rel) !== undefined;
  });
}

/** Copy files from the computer into a project folder. Returns the paths written. */
export async function importFilesInto(dir: string, files: File[]): Promise<string[]> {
  let queue = files.filter((file) => sanitizeProjectEntryName(file.name));
  const existing = await namesIn(dir);
  const there = queue.filter((file) => existing.has(file.name.toLowerCase()));
  if (there.length) {
    const names = there.slice(0, 8).map((file) => file.name).join("\n");
    const title = there.length === 1 ? `Overwrite ${there[0].name}?` : `Overwrite ${there.length} files?`;
    if (there.length === queue.length) {
      if (!(await askConfirm({
        title,
        message: there.length === 1 ? "The copy in the project is lost." : `The copies in the project are lost.\n\n${names}`,
        confirmLabel: "Overwrite",
        danger: true,
      }))) return [];
    } else {
      const answer = await askSaveChanges({
        title,
        message: `These are already in the project:\n\n${names}`,
        saveLabel: "Keep Those, Import the Rest",
        discardLabel: "Overwrite",
      });
      if (answer === "cancel") return [];
      if (answer === "save") queue = queue.filter((file) => !there.includes(file));
    }
  }
  const written: string[] = [];
  const failed: string[] = [];
  for (const file of queue) {
    const rel = joinProjectRel(dir, file.name);
    try {
      if (await ProjectFileSystem.writeFile(rel, new Uint8Array(await file.arrayBuffer()))) written.push(rel);
      else failed.push(file.name);
    } catch (e) {
      console.error("importFilesInto", rel, e);
      failed.push(file.name);
    }
  }
  if (failed.length) notifyError(`Not imported: ${failed.slice(0, 5).join(", ")}${failed.length > 5 ? ` and ${failed.length - 5} more` : ""}.`);
  if (written.length) notifySuccess(written.length === 1 ? `Imported ${written[0]}.` : `Imported ${written.length} files.`);
  return written;
}

/** Move a file or folder into another project folder. Open tabs on it follow. */
export async function moveProjectEntry(rel: string, toDir: string): Promise<boolean> {
  const name = rel.split("/").pop() as string;
  const dest = joinProjectRel(toDir, name);
  const inside = `${toDir}/`.toLowerCase().startsWith(`${rel}/`.toLowerCase());
  if (dest.toLowerCase() === rel.toLowerCase() || inside) return false;
  if ((await namesIn(toDir)).has(name.toLowerCase())) {
    notifyError(`There is already a "${name}" in ${toDir || "the project folder"}.`);
    return false;
  }
  if (!(await ProjectFileSystem.rename(rel, dest))) {
    notifyError(`${name} could not be moved.`);
    return false;
  }
  retargetOpenProjectEditors(rel, dest);
  return true;
}

/** What the last delete took, so it can be put back while Forge is open. */
let lastDeleted: { rel: string; folder: boolean; files: Array<{ rel: string; data: Uint8Array }>; dirs: string[] } | undefined;

export const canUndoDelete = (): string | undefined => lastDeleted?.rel;

export async function undoDelete(): Promise<boolean> {
  const deleted = lastDeleted;
  if (!deleted || !ProjectFileSystem.hasRoot()) return false;
  lastDeleted = undefined;
  if (await ProjectFileSystem.exists(deleted.rel)) {
    notifyError(`${deleted.rel} was not brought back: there is a new one in its place.`);
    lastDeleted = deleted;
    return false;
  }
  for (const dir of deleted.dirs) await ProjectFileSystem.mkdir(dir, { recursive: true });
  const failed: string[] = [];
  for (const file of deleted.files) {
    if (!(await ProjectFileSystem.writeFile(file.rel, file.data).catch(() => false))) failed.push(file.rel);
  }
  if (failed.length) {
    lastDeleted = deleted;
    notifyError(`Not brought back: ${failed.join(", ")}.`);
    return false;
  }
  notifySuccess(`${deleted.rel} is back.`);
  return true;
}

/** Forget what was deleted, as its project is closed. */
export function forgetDeleted(): void {
  lastDeleted = undefined;
}

/**
 * Delete a file or folder after asking. Its open tabs close with it, so none
 * can save it back by accident, and Undo puts the files back.
 */
export async function deleteProjectEntry(rel: string, folder: boolean): Promise<boolean> {
  const name = rel.split("/").pop() as string;
  const tabs = tabsOnProjectPath(rel);
  const unsaved = tabs.filter((tab) => tab.file?.unsaved_changes);
  const files = folder
    ? (await ProjectFileSystem.readdir(rel, { recursive: true }).catch((): string[] => [])).map(slashes)
    : [rel];
  const notes = [
    folder ? (files.length ? `${files.length} ${files.length === 1 ? "file is" : "files are"} deleted with it.` : "It is empty.") : "",
    tabs.length ? (tabs.length === 1 ? "Its open tab closes." : `${tabs.length} open tabs close.`) : "",
    unsaved.length ? `Unsaved changes in ${unsaved.map((tab) => tab.tabName).join(", ")} are lost.` : "",
  ].filter(Boolean).join(" ");
  if (!(await askConfirm({
    title: `Delete the ${folder ? "folder" : "file"} "${name}"?`,
    message: notes || undefined,
    confirmLabel: "Delete",
    danger: true,
  }))) return false;

  // Read first: what can't be read can't be put back, so it is not taken away.
  const kept: Array<{ rel: string; data: Uint8Array }> = [];
  const dirs = folder
    ? [rel, ...(await ProjectFileSystem.readdir(rel, { recursive: true, list_dirs: true }).catch((): string[] => [])).map(slashes)]
    : [];
  try {
    for (const file of files) kept.push({ rel: file, data: await ProjectFileSystem.readFile(file) });
  } catch (e: any) {
    notifyError(`${name} was not deleted: it could not be read to keep a copy for Undo. ${e?.message || e}`);
    return false;
  }
  const ok = folder ? await ProjectFileSystem.rmdir(rel, { recursive: true }) : await ProjectFileSystem.unlink(rel);
  if (!ok) {
    notifyError(`${name} could not be deleted. It may be open in another program.`);
    return false;
  }
  for (const tab of tabs) await tab.remove({ skipUnsavedConfirm: true });
  lastDeleted = { rel, folder, files: kept, dirs };
  notifySuccess(`Deleted ${name}.`, { label: "Undo", run: undoDelete });
  return true;
}
