import * as path from "path";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import { ResourceLoader } from "@core/loaders/ResourceLoader";
import { ERFObject } from "@core/resource/ERFObject";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { bundledMods } from "@engine/multiplayer/mods/bundledMods";
import { isMultiplayer } from "@engine/multiplayer/multiplayerRole";
import { setPrivateThings } from "@engine/multiplayer/private-talks/privateThings";
import { setCompanionTemplates } from "@engine/multiplayer/respec/companionStart";
import { NWScript } from "@engine/nwscript/NWScript";
import type { NWScriptInstance } from "@engine/nwscript/NWScriptInstance";
import { GameState } from "@engine/runtime/GameState";

const FOLDER = 'modules';
const SUFFIX = '_mp.mod';
/** The one for every module of the game. */
const FOR_ALL = 'global';
/** A mod's list of what each player has for themselves. */
const PRIVATE_LIST = 'mp_private';
/** A mod's list of the templates that companions join with. */
const COMPANION_LIST = 'mp_companions';

/** Whether this file only counts in a multiplayer game. `name` is its path in the game's folder, in lower case. */
export const isMultiplayerMod = (name: string): boolean => name.startsWith(`${FOLDER}/`) && name.endsWith(SUFFIX);

/** What this multiplayer game plays with, by file name: the host's own, which a guest gets from them. */
let mods: ReadonlyMap<string, Uint8Array> = new Map();
const opened = new WeakSet<object>();

/** Files in the modules folder take the place of the ones that come with the program. */
export async function readHostMods(): Promise<ReadonlyMap<string, Uint8Array>> {
  const found = await bundledMods();
  for(const file of await GameFileSystem.readdir(FOLDER).catch((): string[] => [])){
    const name = file.replace(/\\/g, '/').toLowerCase();
    if(isMultiplayerMod(name)) found.set(path.basename(name), await GameFileSystem.readFile(file));
  }
  return found;
}

/** Nothing of these is written to the game's folder. */
export function useMods(files: ReadonlyMap<string, Uint8Array>): void {
  mods = files;
}

export const hasMultiplayerMods = (): boolean => mods.size > 0;

/** Reads the lists of all mods, as players may carry their own things to other modules. */
export async function readPrivateThings(): Promise<void> {
  const lists: Record<string, string[]> = { [PRIVATE_LIST]: [], [COMPANION_LIST]: [] };
  for(const [name, data] of isMultiplayer() ? mods : []){
    try{
      const archive = await new ERFObject(data).load();
      for(const list of Object.keys(lists)){
        if(!archive.getResource(list, ResourceTypes.txt)) continue;
        lists[list].push(new TextDecoder().decode(await archive.getResourceBufferByResRef(list, ResourceTypes.txt)));
      }
    }catch(e){
      console.error(`Could not read the lists in ${name}`, e);
    }
  }
  setPrivateThings(lists[PRIVATE_LIST]);
  setCompanionTemplates(lists[COMPANION_LIST]);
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
  for(const name of [moduleName.toLowerCase() + SUFFIX, FOR_ALL + SUFFIX]){
    const data = mods.get(name);
    if(!data) continue;
    try{
      const archive = await new ERFObject(data).load();
      opened.add(archive);
      archives.push(archive);
    }catch(e){
      console.error(`Could not read ${name}`, e);
    }
  }
  return archives;
}

/** Whether this is one that multiplayerArchives opened. */
export const isModArchive = (archive: object): boolean => opened.has(archive);

/** A file that is needed before any module is loaded. A guest may not have the host's mods yet, and takes it from their own. */
export async function readModFile(name: string, type: number): Promise<Uint8Array | undefined> {
  const loose = await ResourceLoader.searchOverride(type, name);
  if(loose) return loose;
  for(const files of [mods, await readHostMods()]){
    const data = files.get(FOR_ALL + SUFFIX);
    if(!data) continue;
    const archive = await new ERFObject(data).load();
    if(archive.getResource(name, type)) return archive.getResourceBufferByResRef(name, type);
  }
  return undefined;
}

/** A script as it is for another module than the one that is loaded. */
export async function readModScript(moduleName: string, scriptName: string): Promise<NWScriptInstance | undefined> {
  let data = await ResourceLoader.searchOverride(ResourceTypes.ncs, scriptName);
  for(const archive of data ? [] : await multiplayerArchives(moduleName)){
    if(!archive.getResource(scriptName, ResourceTypes.ncs)) continue;
    data = await archive.getResourceBufferByResRef(scriptName, ResourceTypes.ncs);
    break;
  }
  if(!data) return undefined;
  const script = new NWScript(data);
  script.name = scriptName;
  return script.newInstance();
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
