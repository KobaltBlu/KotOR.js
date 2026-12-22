/**
 * Which save was loaded last (the debug menu's Reload Last Save).
 *
 * The save's folder name is kept, not its place in the save list: saving
 * or deleting a save moves the others along the list.
 */

/** The localStorage key for one game's last loaded save. */
export function lastLoadedSaveKey(gameKey: string): string {
  return `${gameKey}_last_save`;
}

/** The save in `saves` with folder name `folder`, if it is still there. */
export function findLastLoadedSave<T extends { folderName: string }>(saves: readonly T[], folder: string | null | undefined): T | undefined {
  return folder ? saves.find((save) => save.folderName === folder) : undefined;
}
