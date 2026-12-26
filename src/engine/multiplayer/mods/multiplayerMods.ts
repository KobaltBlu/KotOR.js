import * as path from "path";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import { ResourceLoader } from "@core/loaders/ResourceLoader";
import { ERFObject } from "@core/resource/ERFObject";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { isMultiplayer } from "@engine/multiplayer/multiplayerRole";
import { setPrivateThings } from "@engine/multiplayer/private-talks/privateThings";
import { NWScript } from "@engine/nwscript/NWScript";
import { GameState } from "@engine/runtime/GameState";

const FOLDER = 'modules';
const SUFFIX = '_mp.mod';
/** The one for every module of the game. */
const FOR_ALL = 'global';
/** A mod's list of what each player has for themselves. */
const PRIVATE_LIST = 'mp_private';

/** Whether this file only counts in a multiplayer game. `name` is its path in the game's folder, in lower case. */
export const isMultiplayerMod = (name: string): boolean => name.startsWith(`${FOLDER}/`) && name.endsWith(SUFFIX);

async function installedMods(): Promise<string[]> {
  const files = await GameFileSystem.readdir(FOLDER).catch((): string[] => []);
  return files.filter((file) => isMultiplayerMod(file.replace(/\\/g, '/').toLowerCase()));
}

/** Whether any multiplayer mod is installed. */
export async function hasMultiplayerMods(): Promise<boolean> {
  return (await installedMods()).length > 0;
}

/** Reads the lists of all installed mods, as players may carry their own things to other modules. */
export async function readPrivateThings(): Promise<void> {
  const lists: string[] = [];
  for(const file of isMultiplayer() ? await installedMods() : []){
    try{
      const archive = await new ERFObject(file).load();
      if(!archive.getResource(PRIVATE_LIST, ResourceTypes.txt)) continue;
      lists.push(new TextDecoder().decode(await archive.getResourceBufferByResRef(PRIVATE_LIST, ResourceTypes.txt)));
    }catch(e){
      console.error(`Could not read the list in ${file}`, e);
    }
  }
  setPrivateThings(lists);
}

/**
 * What multiplayer mods change in this module: `<module>_mp.mod` first, then
 * `global_mp.mod`. They come before the module's own archives and, like those,
 * after the override folder. A game for one never reads them.
 */
export async function multiplayerArchives(moduleName: string): Promise<ERFObject[]> {
  await readPrivateThings();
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

/** The host opened a game that was already running, with the module's own scripts. */
export async function addToRunningModule(): Promise<void> {
  const name = GameState.module?.filename;
  if(!name) return;
  const archives = await multiplayerArchives(name);
  await ResourceLoader.AddModuleArchives(archives);
  const changed = archives.flatMap(({ keyList }) => keyList).filter(({ resType }) => resType === ResourceTypes.ncs).map(({ resRef }) => resRef.toLowerCase());
  for(const script of NWScript.scripts.keys()) if(changed.includes(script.toLowerCase())) NWScript.Refresh(script);
}
