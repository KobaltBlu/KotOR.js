import { editorFileProjectRelativePath, normalizeProjectRel } from "@apps/forge/helpers/editorFileProjectPath";
import { ForgeState } from "@apps/forge/states/ForgeState";
import type { TabState } from "@apps/forge/states/tabs/TabState";

/** The open tabs that edit a file of the project. */
export function editorsOf(path: string): TabState[] {
  const wanted = normalizeProjectRel(path).toLowerCase();
  return ForgeState.tabManager.tabs.filter((tab) => tab.file && normalizeProjectRel(editorFileProjectRelativePath(tab.file) ?? '').toLowerCase() === wanted);
}

/** Refuse to write a file that has changes in an open tab, which would be lost or undo this. */
export function mustBeSaved(path: string): void {
  if (editorsOf(path).some((tab) => tab.file?.unsaved_changes)) {
    throw new Error(`${path.slice(path.lastIndexOf('/') + 1)} has unsaved changes in another tab. Save it there first.`);
  }
}
