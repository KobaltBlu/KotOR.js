import * as KotOR from "@apps/forge/KotOR";
import { EditorFile } from "@apps/forge/EditorFile";
import { EditorFileProtocol } from "@apps/forge/enum/EditorFileProtocol";
import { FileTypeManager } from "@apps/forge/FileTypeManager";
import { editorFileProjectRelativePath, normalizeProjectRel } from "@apps/forge/helpers/editorFileProjectPath";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { TabTextEditorState } from "@apps/forge/states/tabs/TabTextEditorState";

const PATIENCE_MS = 5000;
const LOOK_MS = 50;

/** Open a script with the cursor on a line: the project's file when there is a path, or else the game's own source. */
export async function openScriptLine(resref: string, path: string | undefined, line: number): Promise<boolean> {
  const file = path
    ? new EditorFile({ path: `${EditorFileProtocol.FILE}//project.dir/${normalizeProjectRel(path)}`, useProjectFileSystem: true })
    : new EditorFile({ resref, reskey: KotOR.ResourceTypes.nss });
  FileTypeManager.onOpenResource(file);

  const holdsIt = (tab: unknown): tab is TabTextEditorState => tab instanceof TabTextEditorState && (path
    ? normalizeProjectRel(editorFileProjectRelativePath(tab.file) ?? '').toLowerCase() === normalizeProjectRel(path).toLowerCase()
    : String(tab.file?.resref ?? '').toLowerCase() === resref.toLowerCase() && String(tab.file?.ext ?? 'nss').toLowerCase() === 'nss');
  for (let waited = 0; waited < PATIENCE_MS; waited += LOOK_MS) {
    const editor = ForgeState.tabManager.tabs.find(holdsIt)?.editor;
    // The text comes after the editor does.
    if ((editor?.getModel()?.getLineCount() ?? 0) >= line) {
      // An editor that has just opened puts its cursor at the top.
      await new Promise((resolve) => { setTimeout(resolve, LOOK_MS); });
      editor!.revealLineInCenter(line);
      editor!.setPosition({ lineNumber: line, column: 1 });
      editor!.focus();
      return true;
    }
    await new Promise((resolve) => { setTimeout(resolve, LOOK_MS); });
  }
  return false;
}
