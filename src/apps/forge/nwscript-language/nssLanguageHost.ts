/**
 * Host hooks so NSS language providers stay free of ForgeState import cycles.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file nssLanguageHost.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import type * as monacoEditor from "monaco-editor/esm/vs/editor/editor.api";

export interface NSSEditorTabLike {
  file?: { resref?: string; ext?: string; path?: string; archive_path?: string; useGameFileSystem?: boolean };
  code: string;
  resolvedIncludes: Map<string, string>;
  editor?: monacoEditor.editor.IStandaloneCodeEditor;
  show(): void;
}

export interface ProjectNSSFile {
  path: string;
  resref: string;
  text: string;
}

export interface NSSLanguageHost {
  getEngineTypes(): Array<{ name: string; index: number }>;
  findTabForModel(model: monacoEditor.editor.ITextModel): NSSEditorTabLike | undefined;
  listNssTabs(): NSSEditorTabLike[];
  listProjectNss(): Promise<ProjectNSSFile[]>;
  openNss(resref: string, buffer?: Uint8Array): void;
  getNwscriptBuffer(): Uint8Array | undefined;
  loadNssBuffer?(resref: string): Promise<Uint8Array | undefined>;
  writeProjectFile?(path: string, text: string): Promise<boolean>;
  /** Whether to go on and rename in these files, which aren't open and so are saved at once. */
  confirmRenameInFiles?(paths: string[], from: string, to: string): Promise<boolean>;
  /** Say that a rename changed these files, with a way to take it back. */
  renamedInFiles?(paths: string[], undo: () => Promise<string[]>): void;
  resolveIncludes?(text: string): Promise<Map<string, string>>;
}
