/**
 * Structural handle types for the browser game folder.
 *
 * GameFileSystem only needs a small part of the File System Access API, so it
 * checks the shape of a handle rather than `instanceof`. That lets native
 * handles, the webkitdirectory adapter and the read-only overlay share one
 * code path.
 *
 * @file GameHandles.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** How the game may use the install folder. */
export type GameDirectoryAccess = 'readwrite' | 'readonly';

/** Marks handles built by KotOR.js itself; they must never be stored in IndexedDB. */
export const VIRTUAL_GAME_HANDLE = Symbol.for('kotorjs.virtualGameHandle');

export interface GameFileHandle {
  readonly kind: 'file';
  readonly name: string;
  getFile(): Promise<File>;
}

export interface GameDirectoryHandle {
  readonly kind: 'directory';
  readonly name: string;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<GameDirectoryHandle>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<GameFileHandle>;
  values(): AsyncIterableIterator<GameFileHandle | GameDirectoryHandle>;
  removeEntry?(name: string, options?: { recursive?: boolean }): Promise<void>;
  queryPermission?(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>;
  requestPermission?(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>;
}

export function isGameFileHandle(handle: unknown): handle is GameFileHandle {
  return !!handle && typeof handle === 'object' &&
    typeof (handle as GameFileHandle).getFile === 'function';
}

/** True for handles KotOR.js built in memory (webkitdirectory tree, read-only overlay). */
export function isVirtualGameHandle(handle: unknown): boolean {
  return !!handle && typeof handle === 'object' && !!(handle as any)[VIRTUAL_GAME_HANDLE];
}

export function domError(name: 'NotFoundError' | 'NotAllowedError' | 'TypeMismatchError' | 'InvalidModificationError', message: string): Error {
  if(typeof DOMException === 'function'){
    return new DOMException(message, name);
  }
  const err = new Error(message);
  err.name = name;
  return err;
}
