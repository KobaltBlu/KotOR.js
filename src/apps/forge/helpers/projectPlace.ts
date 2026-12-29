/**
 * Where a file goes in the open project, and asking the user about it.
 *
 * @file projectPlace.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import type { EditorFile } from "@apps/forge/EditorFile";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { sanitizeProjectEntryName } from "@apps/forge/helpers/projectExplorerActions";
import { askConfirm, askSaveInProject } from "@apps/forge/messages/ForgeMessages";
import { DEFAULT_BLUEPRINT_DIR, isBlueprintExt, projectFileIndex } from "@apps/forge/module-editor/blueprints/blueprintClone";

/** Where a file of this name goes in the project: over the one it already has, else with others of its kind. */
export async function projectPlaceFor(name: string, index?: Map<string, string>): Promise<{ path: string; exists: boolean }> {
  const existing = (index ?? (await projectFileIndex())).get(name.toLowerCase());
  if (existing) return { path: existing, exists: true };
  const ext = name.split(".").pop() ?? "";
  return { path: isBlueprintExt(ext) ? `${DEFAULT_BLUEPRINT_DIR}/${name}` : name, exists: false };
}

/**
 * Offer to save a file that has nowhere to go back to (new, or out of an
 * archive) in the open project. The path picked there, "elsewhere" for a Save
 * As, or undefined when cancelled.
 */
export async function chooseProjectPlace(file: EditorFile): Promise<{ path: string } | "elsewhere" | undefined> {
  if (!ProjectFileSystem.hasRoot()) return "elsewhere";
  const source = file.archive_path || file.archive_path2;
  const answer = await askSaveInProject({
    message: source
      ? `${file.getFilename()} is from ${source.split(/[\\/]/).pop()}, which is not changed. The project gets its own copy.`
      : "This file has not been saved yet.",
    value: file.getFilename(),
    problem: (value) => sanitizeProjectEntryName(value)
      ? undefined
      : "The name cannot be empty or contain \\ / : * ? \" < > |",
  });
  if (!answer) return undefined;
  if (answer === "elsewhere") return answer;
  const name = answer.name.includes(".") ? answer.name : `${answer.name}.${file.ext}`;
  const place = await projectPlaceFor(name);
  if (place.exists && !(await askConfirm({
    title: `Overwrite ${name} in the project?`,
    message: "The copy there now is lost.",
    confirmLabel: "Overwrite",
    danger: true,
  }))) {
    return undefined;
  }
  return { path: place.path };
}
