/**
 * Where recovery copies of edited tabs are kept: the app's own database, never
 * next to the file that was edited.
 *
 * @file recoveryStore.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { createStore, del, entries, set } from "idb-keyval";
import type { StoredEditorFile } from "@apps/forge/EditorFile";

/** The project a file belongs to. Its handle tells two folders of the same name apart. */
export interface RecoveryProject {
  name: string;
  path?: string;
  handle?: FileSystemDirectoryHandle;
}

export interface RecoveryCopy {
  id: string;
  /** The window that wrote it. */
  session: string;
  savedAt: number;
  game: string;
  /** Set for files read from a project: they can't be opened without it. */
  project?: RecoveryProject;
  tabType: string;
  name: string;
  file: StoredEditorFile;
  /** What the tab keeps besides its file, for editors of more than one. */
  state?: unknown;
}

let store: ReturnType<typeof createStore> | undefined;
const copies = () => (store ??= createStore("kotor-forge-recovery", "copies"));

export const recoveryStore = {
  put: (copy: RecoveryCopy): Promise<void> => set(copy.id, copy, copies()),
  remove: (id: string): Promise<void> => del(id, copies()),
  /** Newest first. */
  all: async (): Promise<RecoveryCopy[]> => (await entries<string, RecoveryCopy>(copies()))
    .map(([, copy]) => copy)
    .filter((copy) => !!copy?.id && !!copy.tabType && !!copy.file)
    .sort((a, b) => b.savedAt - a.savedAt),
};
