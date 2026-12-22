/**
 * Browser-private storage (OPFS) for what the game writes in read-only mode:
 * saves, `gameinprogress/` and screenshots. One folder per game profile, so
 * saves follow the game rather than a particular install.
 *
 * @file opfsRuntimeStorage.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { MemoryGameDirectoryHandle } from "@core/filesystem/adapters/MemoryGameDirectoryHandle";
import { OverlayGameDirectoryHandle } from "@core/filesystem/adapters/OverlayGameDirectoryHandle";
import { GameDirectoryHandle } from "@core/filesystem/handles/GameHandles";

export const OPFS_RUNTIME_DIR = 'kotorjs-runtime';

function sanitizeProfileKey(profileKey: string): string {
  return String(profileKey || 'kotor').toLowerCase().replace(/[^a-z0-9_-]/g, '_') || 'kotor';
}

/** OPFS is there and its files can be written with createWritable (Firefox 111+, Chromium 102+). */
export function supportsWritableOpfs(win: any = globalThis): boolean {
  const storage = win?.navigator?.storage;
  return !!storage && typeof storage.getDirectory === 'function' &&
    typeof win?.FileSystemFileHandle?.prototype?.createWritable === 'function';
}

/** The writable folder for one game profile. */
export async function getOpfsRuntimeDirectory(profileKey: string): Promise<GameDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  const runtime = await root.getDirectoryHandle(OPFS_RUNTIME_DIR, { create: true });
  return await runtime.getDirectoryHandle(sanitizeProfileKey(profileKey), { create: true }) as unknown as GameDirectoryHandle;
}

/**
 * Wrap a read-only install folder with the profile's OPFS folder on top.
 * `gameinprogress/` is kept in memory: every load and new game rebuilds it, and
 * each OPFS file operation costs tens of milliseconds in Firefox.
 */
export async function createReadOnlyGameRoot(install: GameDirectoryHandle, profileKey: string): Promise<OverlayGameDirectoryHandle> {
  const storage = await getOpfsRuntimeDirectory(profileKey);
  void removeStoredGameInProgress(storage);
  return OverlayGameDirectoryHandle.create(install, storage, new MemoryGameDirectoryHandle(''));
}

/** Free the `gameinprogress/` copy earlier versions kept in OPFS. Never throws. */
async function removeStoredGameInProgress(storage: GameDirectoryHandle): Promise<void> {
  try{
    await storage.removeEntry?.('gameinprogress', { recursive: true });
  }catch{
    // Not there, or in use by another tab of an older version.
  }
}

/**
 * Ask the browser not to clear this site's storage under pressure; saves live
 * there in read-only mode. Firefox may ask the user. Never throws.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  try{
    const storage = (globalThis as any).navigator?.storage;
    if(!storage?.persist) return false;
    if(storage.persisted && await storage.persisted()) return true;
    return !!(await storage.persist());
  }catch{
    return false;
  }
}
