import * as path from "path";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import { GFFObject } from "@core/resource/GFFObject";
import { saveGuestHeroes } from "@engine/multiplayer/hero/guestHeroes";
import { packFiles, unpackFiles } from "@engine/multiplayer/snapshot/snapshotPack";
import { GameState } from "@engine/runtime/GameState";
import { ModuleLoadCoordinator } from "@engine/runtime/ModuleLoadCoordinator";
import { CurrentGame } from "@engine/save/CurrentGame";
import { SaveGame } from "@engine/save/SaveGame";

/** Folders that exist in memory only, so two windows on one install never share files. */
const HOST_WORK = 'mp-host-work';
const HOST_SAVE = 'mp-host-save';
const GUEST_WORK = 'mp-guest-work';
const GUEST_SAVES = 'mp-guest-saves';
const GUEST_SAVE = 'snapshot';
/** Numbers left for what the host makes after the snapshot; the guest's own objects go above. */
const HOST_ID_ROOM = 0x1000000;

async function copyWorkingFiles(from: string, to: string, withOtherAreas: boolean): Promise<void> {
  // The desktop app only makes this folder once there is something to put in it.
  if(!await GameFileSystem.exists(from)) return;
  for(const file of await GameFileSystem.readdir(from)){
    if(!withOtherAreas && path.extname(file).toLowerCase() === '.sav') continue;
    await GameFileSystem.writeFile(path.join(to, path.basename(file)), await GameFileSystem.readFile(file));
  }
}

/** Joining needs only the area the party is in: a guest gets a new snapshot when they move. */
export async function takeSnapshot(): Promise<Uint8Array> {
  return packFiles(await saveInMemory(false));
}

/** The running game as a save, built in memory. The host's own saves are not touched. */
export function saveInMemory(withOtherAreas: boolean): Promise<Map<string, Uint8Array>> {
  return CurrentGame.alone(() => pack(withOtherAreas));
}

async function pack(withOtherAreas: boolean): Promise<Map<string, Uint8Array>> {
  const module = GameState.module;
  if(!module?.area) throw new Error('No area is loaded');
  const workDir = CurrentGame.gameinprogress_dir;
  const skipAutoSave = ModuleLoadCoordinator.skipAutoSave;
  GameFileSystem.mountMemoryFolder(HOST_WORK);
  GameFileSystem.mountMemoryFolder(HOST_SAVE);
  try{
    await copyWorkingFiles(workDir, HOST_WORK, withOtherAreas);
    ModuleLoadCoordinator.skipAutoSave = true;
    CurrentGame.gameinprogress_dir = HOST_WORK;
    await module.save(true, true);
    await CurrentGame.ExportToSaveFolder(HOST_SAVE);
    await SaveGame.ExportSaveNFO(HOST_SAVE, 'Multiplayer', 0);
    await SaveGame.ExportGlobalVars(HOST_SAVE);
    await GameState.PartyManager.Export(HOST_SAVE);
    await saveGuestHeroes(HOST_SAVE);
    const files = new Map<string, Uint8Array>();
    for(const file of await GameFileSystem.readdir(HOST_SAVE)){
      files.set(path.basename(file), await GameFileSystem.readFile(file));
    }
    return files;
  }finally{
    CurrentGame.gameinprogress_dir = workDir;
    ModuleLoadCoordinator.skipAutoSave = skipAutoSave;
    GameFileSystem.unmountMemoryFolder(HOST_WORK);
    GameFileSystem.unmountMemoryFolder(HOST_SAVE);
  }
}

/** The host is in an area that this player's game doesn't have. */
export class MissingModule extends Error {}

async function checkModule(files: ReadonlyMap<string, Uint8Array>): Promise<void> {
  const info = files.get('savenfo.res');
  const name = String(info ? new GFFObject(info).getFieldByLabel('LASTMODULE')?.getValue() ?? '' : '').toLowerCase();
  if(!name) return;
  const installed = await GameFileSystem.readdir('modules');
  const has = installed.some((file) => [`${name}.rim`, `${name}.mod`].includes(file.replace(/\\/g, '/').split('/').pop()!.toLowerCase()));
  if(!has) throw new MissingModule(`The host went to an area that your game doesn't have: ${name}`);
}

/** On a guest: loads what `takeSnapshot` made. Resolves once the load has started its module. */
export async function loadSnapshot(packed: Uint8Array): Promise<void> {
  const files = unpackFiles(packed);
  await checkModule(files);
  GameFileSystem.unmountMemoryFolder(GUEST_SAVES);
  GameFileSystem.mountMemoryFolder(GUEST_SAVES);
  GameFileSystem.mountMemoryFolder(GUEST_WORK);
  GameState.GameObjectManager.firstId = HOST_ID_ROOM;
  const dir = path.join(GUEST_SAVES, GUEST_SAVE);
  for(const [name, data] of files) await GameFileSystem.writeFile(path.join(dir, name), data);
  CurrentGame.gameinprogress_dir = GUEST_WORK;
  // Its info is read on load, once the folder below is set.
  const save = new SaveGame(GUEST_SAVE, { loadNFO: false });
  save.directory = dir;
  await save.load();
}

/** Puts a guest's folders back to the ones their own games use. */
export function dropSnapshotFolders(): void {
  GameState.GameObjectManager.resetFirstId();
  if(CurrentGame.gameinprogress_dir === GUEST_WORK) CurrentGame.gameinprogress_dir = 'gameinprogress';
  GameFileSystem.unmountMemoryFolder(GUEST_SAVES);
  GameFileSystem.unmountMemoryFolder(GUEST_WORK);
}
