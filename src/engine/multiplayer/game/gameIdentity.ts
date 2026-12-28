import * as path from "path";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import { KEYManager } from "@core/managers/KEYManager";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { FILE_FOLDERS, filesThatMatter, isFromMod, markOf, withMark } from "@engine/multiplayer/game/gameFiles";
import type { GameIdentity } from "@engine/multiplayer/session/HostSession";
import { GameState } from "@engine/runtime/GameState";

/** Whether the game itself, without mods, has a file of this name. */
function isOurs(name: string): boolean {
  const { name: resRef, ext } = path.parse(name);
  return !!KEYManager.Key?.getFileKey(resRef, ResourceTypes[ext.slice(1)]);
}

/** An archive begins with the list of what is in it and how large each part is, which tells two of them apart. */
const ARCHIVE_BYTES = 64 * 1024;
const AT_ONCE = 16;
/** The game keeps using the files it found when it started, so each is read once. */
const marks = new Map<string, Promise<string>>();

async function readMark(name: string): Promise<string> {
  try{
    if(!name.toLowerCase().endsWith('.mod')) return markOf(await GameFileSystem.readFile(name));
    const file = await GameFileSystem.open(name);
    try{
      const start = new Uint8Array(ARCHIVE_BYTES);
      await GameFileSystem.read(file, start, 0, ARCHIVE_BYTES, 0);
      return markOf(start);
    }finally{
      await GameFileSystem.close(file);
    }
  }catch(e){
    console.warn(`Could not compare ${name} with the other player's`, e);
    return '';
  }
}

/** Adds what is in the files that came with mods. */
async function markFiles(files: readonly string[], found: readonly string[]): Promise<string[]> {
  const real = new Map(found.map((name) => [name.replace(/\\/g, '/').toLowerCase(), name]));
  const marked = [...files];
  const left = files.map((name, i) => ({ name, i })).filter(({ name }) => isFromMod(name));
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for(let next = left.pop(); next; next = left.pop()){
      const { name, i } = next;
      if(!marks.has(name)) marks.set(name, readMark(real.get(name) ?? name));
      const mark = await marks.get(name);
      if(mark) marked[i] = withMark(name, mark);
    }
  }));
  return marked;
}

export async function gameIdentity(): Promise<GameIdentity> {
  // A game without one of the folders is fine.
  const names = await Promise.all(FILE_FOLDERS.map((folder) => GameFileSystem.readdir(folder, { recursive: true }).catch((): string[] => [])));
  const found = names.flat();
  return { gameKey: GameState.GameKey, files: await markFiles(filesThatMatter(found, isOurs), found) };
}
