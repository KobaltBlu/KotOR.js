/**
 * What open tabs hold that isn't saved yet, for building a module without
 * saving anything.
 *
 * @file unsavedTabBuffers.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { ForgeState } from "@apps/forge/states/ForgeState";
import {
  editorFileGameRelativePath,
  editorFileProjectRelativePath,
} from "@apps/forge/helpers/editorFileProjectPath";
import { normalizeProjectRelativePath } from "@apps/forge/helpers/forgeNcsCompilePaths";

/**
 * The unsaved files of the project, by project path, as saving them now would
 * write them. Files edited in the game folder are included by name, since the
 * build can use those too, unless the project has its own. The module editor
 * is left out: its files are taken from the module itself.
 */
export async function unsavedTabBuffers(projectFiles: string[] = []): Promise<Record<string, Uint8Array>> {
  const inProject: Record<string, Uint8Array> = {};
  const inGame: Record<string, Uint8Array> = {};
  for (const tab of [...(ForgeState.tabManager?.tabs || [])]) {
    const file = tab?.file;
    if (!file?.unsaved_changes || tab.type === "TabModuleEditorState") continue;
    const projectPath = editorFileProjectRelativePath(file);
    const path = projectPath ?? editorFileGameRelativePath(file);
    if (!path) continue;
    const parts = await tab.getUnsavedFiles();
    for (const [ext, data] of Object.entries(parts)) {
      if (!data?.length) continue;
      const target = normalizeProjectRelativePath(path).replace(/\.[^./]+$/, "") + `.${ext}`;
      if (projectPath) inProject[target] = data;
      else inGame[target.split("/").pop()!] = data;
    }
  }
  const names = new Set([...projectFiles, ...Object.keys(inProject)]
    .map((path) => normalizeProjectRelativePath(path).split("/").pop()!.toLowerCase()));
  for (const [name, data] of Object.entries(inGame)) {
    if (!names.has(name.toLowerCase())) inProject[name] = data;
  }
  return inProject;
}
