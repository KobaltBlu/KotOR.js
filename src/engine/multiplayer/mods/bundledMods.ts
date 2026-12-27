import { GameState } from "@engine/runtime/GameState";

/** Next to the game's own pages; a build without mods has no such folder. */
const FOLDER = '../multiplayer-mods';

/** The multiplayer mods that come with this program, by file name. */
export async function bundledMods(): Promise<Map<string, Uint8Array>> {
  const mods = new Map<string, Uint8Array>();
  const at = (file: string) => new URL(`${FOLDER}/${GameState.GameKey}/${file}`, document.baseURI);
  try{
    const list = await fetch(at('index.json'));
    if(!list.ok) return mods;
    const names = await list.json() as string[];
    const files = await Promise.all(names.map(async (name) => {
      const file = await fetch(at(name));
      if(!file.ok) throw new Error(`${name}: ${file.status}`);
      return new Uint8Array(await file.arrayBuffer());
    }));
    names.forEach((name, i) => mods.set(name.toLowerCase(), files[i]));
  }catch(e){
    console.warn('No multiplayer mods came with the program', e);
    mods.clear();
  }
  return mods;
}
