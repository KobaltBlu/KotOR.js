import * as path from "path";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import { CurrentGame } from "@engine/save/CurrentGame";

/** Free space is counted in blocks of this size. */
const BLOCK_SIZE = 0x4000;
/** Blocks that must be free to start a new save (about 26 MB). */
const NEW_SAVE_BLOCKS = 1600;
/** Blocks that must be free to start the game at all (about 79 MB). */
const PLAY_BLOCKS = 4802;
/** Allowed for a file whose size can't be read, and for a module not stored yet. */
const UNKNOWN_FILE_SIZE = 2500000;
/** Allowed when nothing of the game is stored yet. */
const FIRST_MODULE_SIZE = 3750000;

/**
 * Keeps a save from being started that the drive has no room for, since the
 * slot is emptied before it is written. Where the free space can't be known
 * (in a browser) every save goes ahead.
 */
export class SaveSpace {

  /** What the next save is expected to need, worked out as each module loads. */
  static estimatedSize = 0;

  private static async folderSize(folder: string, unknown = 0): Promise<{ files: number, bytes: number }> {
    let files: string[] = [];
    try{
      files = await GameFileSystem.readdir(folder);
    }catch(e){}
    let bytes = 0;
    for(const file of files) bytes += (await GameFileSystem.getFileSize(file)) ?? unknown;
    return { files: files.length, bytes };
  }

  /** @param moduleName the module now loading; one visited before is already stored */
  static async updateEstimate(moduleName: string): Promise<void> {
    if((await GameFileSystem.getFreeSpace()) === undefined) return;
    const fromSaved = await CurrentGame.IsModuleSaved(moduleName);
    const { files, bytes } = await SaveSpace.folderSize(CurrentGame.gameinprogress_dir, UNKNOWN_FILE_SIZE);
    const size = files ? bytes + (fromSaved ? 0 : UNKNOWN_FILE_SIZE) : FIRST_MODULE_SIZE;
    SaveSpace.estimatedSize = Math.trunc(size * 10 / 9);
  }

  /** Whether a save fits, counting what the slot it replaces gives back. */
  static async hasRoomFor(slotFolder: string): Promise<boolean> {
    const free = await GameFileSystem.getFreeSpace();
    if(free === undefined) return true;
    if(free >= SaveSpace.estimatedSize) return true;
    return free + (await SaveSpace.folderSize(slotFolder)).bytes >= SaveSpace.estimatedSize;
  }

  /** Whether there is room for an autosave a script asks for. */
  static async hasRoomForAutoSave(): Promise<boolean> {
    const free = await GameFileSystem.getFreeSpace();
    return free === undefined || Math.trunc(free / BLOCK_SIZE) > NEW_SAVE_BLOCKS;
  }

  /** Megabytes to free before the save screen lets the player save; 0 when there is room. */
  static async missingMegabytes(slotFolder?: string): Promise<number> {
    const free = await GameFileSystem.getFreeSpace();
    if(free === undefined) return 0;
    const slot = slotFolder ? (await SaveSpace.folderSize(slotFolder)).bytes : 0;
    const blocks = Math.trunc(free / BLOCK_SIZE) + Math.ceil(slot / BLOCK_SIZE);
    return blocks < NEW_SAVE_BLOCKS ? (NEW_SAVE_BLOCKS - blocks) * BLOCK_SIZE * 1e-6 : 0;
  }

  /** Megabytes to free before the title screen lets the player go on; 0 when there is room. */
  static async missingMegabytesToPlay(): Promise<number> {
    const free = await GameFileSystem.getFreeSpace();
    if(free === undefined) return 0;
    const blocks = Math.trunc(free / BLOCK_SIZE);
    return blocks < PLAY_BLOCKS ? (PLAY_BLOCKS - blocks) * BLOCK_SIZE * 1e-6 : 0;
  }
}
