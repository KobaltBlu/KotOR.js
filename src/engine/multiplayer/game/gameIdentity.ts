import * as path from "path";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import { KEYManager } from "@core/managers/KEYManager";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { FILE_FOLDERS, filesThatMatter } from "@engine/multiplayer/game/gameFiles";
import type { GameIdentity } from "@engine/multiplayer/session/HostSession";
import { GameState } from "@engine/runtime/GameState";

/** Whether the game itself, without mods, has a file of this name. */
function isOurs(name: string): boolean {
  const { name: resRef, ext } = path.parse(name);
  return !!KEYManager.Key?.getFileKey(resRef, ResourceTypes[ext.slice(1)]);
}

export async function gameIdentity(): Promise<GameIdentity> {
  // A game without one of the folders is fine.
  const names = await Promise.all(FILE_FOLDERS.map((folder) => GameFileSystem.readdir(folder, { recursive: true }).catch((): string[] => [])));
  return { gameKey: GameState.GameKey, appVersion: process.env.VERSION ?? 'unknown', files: filesThatMatter(names.flat(), isOurs) };
}
