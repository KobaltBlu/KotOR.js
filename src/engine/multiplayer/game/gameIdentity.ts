import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import { isMultiplayerMod } from "@engine/multiplayer/mods/multiplayerMods";
import type { GameIdentity } from "@engine/multiplayer/session/HostSession";
import { GameState } from "@engine/runtime/GameState";

/** Folders whose files change what an area holds or how it plays. */
const CONTENT_FOLDERS = ['modules', 'override', 'lips'];

const toHex = (digest: ArrayBuffer): string => [...new Uint8Array(digest)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');

/** Tells installs with different modules or mods apart by their file names, and multiplayer mods by what is in them. */
async function contentId(): Promise<string> {
  const names: string[] = [];
  for(const folder of CONTENT_FOLDERS){
    try{
      for(const file of await GameFileSystem.readdir(folder, { recursive: true })){
        const name = file.replace(/\\/g, '/').toLowerCase();
        const mark = isMultiplayerMod(name) ? toHex(await crypto.subtle.digest('SHA-256', new Uint8Array(await GameFileSystem.readFile(file)))) : '';
        names.push(name + mark);
      }
    }catch{
      // A game without this folder is fine.
    }
  }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(names.sort().join('\n')));
  return toHex(digest);
}

export async function gameIdentity(): Promise<GameIdentity> {
  return { gameKey: GameState.GameKey, appVersion: process.env.VERSION ?? 'unknown', contentId: await contentId() };
}
