import { EditorFile } from "@apps/forge/EditorFile";

export interface TabStoreState {
  type: string;
  file: EditorFile;
  /** Shown next to the others. */
  side?: boolean;
  /** The game it was opened in. Both games use the same file paths. */
  game?: string;
  /** The recovery copy kept of it, when it has unsaved changes. */
  copy?: string;
}
