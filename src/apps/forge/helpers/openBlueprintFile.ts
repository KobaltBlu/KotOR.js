/**
 * Open a blueprint (UT*) in its editor: a project file by path, or by name
 * (the project's copy when it has one, else the bytes given).
 *
 * @file openBlueprintFile.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import * as KotOR from "@apps/forge/KotOR";
import { EditorFile } from "@apps/forge/EditorFile";
import { FileTypeManager } from "@apps/forge/FileTypeManager";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { projectFileIndex, type BlueprintExt } from "@apps/forge/module-editor/blueprints/blueprintClone";

export type OpenBlueprintTarget =
  | { path: string }
  | { resref: string; ext: BlueprintExt; buffer?: Uint8Array };

export async function openBlueprintFile(target: OpenBlueprintTarget): Promise<boolean> {
  let path = "path" in target ? target.path : undefined;
  if (!path && "resref" in target) {
    path = (await projectFileIndex()).get(`${target.resref.toLowerCase()}.${target.ext}`);
  }
  if (path) {
    // A tab already open on this path was read before the file was last
    // written (a clone made under the name of one deleted while its tab
    // stayed open, say). Without edits of its own it is reopened from the
    // file, so saving it never writes back what it read before.
    const rel = path.replace(/\\/g, "/").toLowerCase();
    const stale = ForgeState.tabManager?.tabs?.find((tab) => {
      const file = tab.getFile?.();
      return !!file?.useProjectFileSystem
        && String(file.path || "").replace(/\\/g, "/").toLowerCase() === rel
        && !file.unsaved_changes;
    });
    // Closed the way its own close button closes it, so it leaves the project's open files too.
    stale?.remove({ skipUnsavedConfirm: true });
    FileTypeManager.onOpenResource(new EditorFile({
      path: EditorFile.referenceURIForProjectRelative(path),
      useProjectFileSystem: true,
    }));
    return true;
  }
  if ("resref" in target && target.buffer?.length) {
    FileTypeManager.onOpenResource(new EditorFile({
      resref: target.resref.toLowerCase(),
      reskey: (KotOR.ResourceTypes as unknown as Record<string, number>)[target.ext],
      buffer: target.buffer,
    }));
    return true;
  }
  return false;
}
