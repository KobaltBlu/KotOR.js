import * as path from "path";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import { Utility } from "@core/utility/Utility";
import type { SaveFiles } from "@engine/multiplayer/guest-saves/guestSave";
import { INFO_FILE, MULTIPLAYER_FILE, PICTURE_FILE, readMultiplayerFile, textOf } from "@engine/multiplayer/guest-saves/multiplayerFile";
import { SaveGame } from "@engine/save/SaveGame";

const ARCHIVE = 'SAVEGAME.sav';
/** All a save may consist of; a host can't put anything else in this player's folder. */
const ALLOWED = new Set([ARCHIVE, INFO_FILE, 'GLOBALVARS.res', 'PARTYTABLE.res', MULTIPLAYER_FILE, PICTURE_FILE]);
/** The first two slots are for the game's own quick and automatic saves. */
const FIRST_SLOT = 2;

async function readOrigin(dir: string): Promise<string> {
  try{
    const extra = path.join(dir, MULTIPLAYER_FILE);
    if(!await GameFileSystem.exists(extra)) return '';
    const file = readMultiplayerFile(await GameFileSystem.readFile(extra), await GameFileSystem.readFile(path.join(dir, INFO_FILE)));
    return file ? textOf(file, 'Origin') : '';
  }catch{
    return '';
  }
}

const folderOf = (slot: number): string => `${Utility.PadInt(slot, 6)} - Game${slot - 1}`;

/** The slot an earlier version of the same save is in, or a new one. This player's other saves are never written over. */
async function slotFor(origin: string): Promise<{ slot: number; folder: string }> {
  for(const save of SaveGame.saves){
    if(save.getSaveNumber() >= FIRST_SLOT && !save.readOnly && await readOrigin(save.directory) === origin){
      return { slot: save.getSaveNumber(), folder: save.folderName };
    }
  }
  let slot = Math.max(SaveGame.NEXT_SAVE_ID, FIRST_SLOT);
  // Another window on the same install may have saved since the list was read.
  while(await GameFileSystem.exists(path.join(SaveGame.base_directory, folderOf(slot)))) slot++;
  return { slot, folder: folderOf(slot) };
}

/** Puts a save the host made for this player among their own. */
export async function storeSave(files: SaveFiles): Promise<void> {
  const info = files.get(INFO_FILE);
  const extra = files.get(MULTIPLAYER_FILE);
  const archive = files.get(ARCHIVE);
  const origin = info && extra && readMultiplayerFile(extra, info);
  if(!archive || !origin || [...files.keys()].some((name) => !ALLOWED.has(name))) throw new Error('The host sent something that is not a save');
  const { slot, folder } = await slotFor(textOf(origin, 'Origin'));
  const dir = await SaveGame.ensureSlotFolder(folder);
  await SaveGame.cleanSaveFolder(dir);
  // Last, as a folder without it is not taken for a save.
  for(const [name, data] of files) if(name !== ARCHIVE) await GameFileSystem.writeFile(path.join(dir, name), data);
  await GameFileSystem.writeFile(path.join(dir, ARCHIVE), archive);
  await SaveGame.listSave(folder, slot);
}
