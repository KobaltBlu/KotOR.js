import * as path from "path";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import { ResourceLoader } from "@core/loaders/ResourceLoader";
import { ERFObject } from "@core/resource/ERFObject";
import { isMultiplayer } from "@engine/multiplayer/multiplayerRole";
import { GameState } from "@engine/runtime/GameState";

const FOLDER = 'modules';
const SUFFIX = '_mp.mod';
/** The one for every module of the game. */
const FOR_ALL = 'global';

/** Whether this file only counts in a multiplayer game. `name` is its path in the game's folder, in lower case. */
export const isMultiplayerMod = (name: string): boolean => name.startsWith(`${FOLDER}/`) && name.endsWith(SUFFIX);

/** Whether any multiplayer mod is installed. */
export async function hasMultiplayerMods(): Promise<boolean> {
  const files = await GameFileSystem.readdir(FOLDER).catch((): string[] => []);
  return files.some((file) => isMultiplayerMod(file.replace(/\\/g, '/').toLowerCase()));
}

/**
 * What multiplayer mods change in this module: `<module>_mp.mod` first, then
 * `global_mp.mod`. They come before the module's own archives and, like those,
 * after the override folder. A game for one never reads them.
 */
export async function multiplayerArchives(moduleName: string): Promise<ERFObject[]> {
  if(!isMultiplayer()) return [];
  const archives: ERFObject[] = [];
  for(const name of [moduleName.toLowerCase(), FOR_ALL]){
    const file = path.join(FOLDER, name + SUFFIX);
    if(!await GameFileSystem.exists(file)) continue;
    try{
      archives.push(await new ERFObject(file).load());
    }catch(e){
      console.error(`Could not read ${file}`, e);
    }
  }
  return archives;
}

/** The host opened a game that was already running. Scripts that ran in this module before stay as they are until the next one. */
export async function addToRunningModule(): Promise<void> {
  const name = GameState.module?.filename;
  if(name) await ResourceLoader.AddModuleArchives(await multiplayerArchives(name));
}
