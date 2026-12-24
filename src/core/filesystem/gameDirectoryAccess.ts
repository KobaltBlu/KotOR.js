/**
 * Persist KotOR / TSL install folders independently of the in-memory profile.
 *
 * Directory handles cannot always ride along on `Profiles.*` after a config
 * merge, so they are also stored under dedicated IndexedDB keys.
 *
 * @file gameDirectoryAccess.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { get, set, del } from "idb-keyval";
import { ConfigClient } from "@core/filesystem/ConfigClient";
import { GameDirectoryAccess, GameDirectoryHandle, isVirtualGameHandle } from "@core/filesystem/handles/GameHandles";
import type { OverlayGameDirectoryHandle } from "@core/filesystem/adapters/OverlayGameDirectoryHandle";
import { createReadOnlyGameRoot } from "@core/filesystem/adapters/opfsRuntimeStorage";

export function gameDirectoryHandleIdbKey(gameKey: string): string {
  return `game_directory_handle_${String(gameKey || "").toLowerCase()}`;
}

/**
 * True for a live File System Access handle. Do not use `instanceof`:
 * webpack/HMR and JSON stubs (`{ name }`) make that check fail while
 * `getDirectoryHandle` still works on the native object.
 */
export function isUsableDirectoryHandle(handle: unknown): handle is FileSystemDirectoryHandle {
  if (!handle || typeof handle !== "object") {
    return false;
  }
  const dir = handle as FileSystemDirectoryHandle;
  return typeof dir.getDirectoryHandle === "function" && typeof dir.getFileHandle === "function";
}

/**
 * Store a native directory handle for the profile, with the name to show for it
 * (a Mac install's own folder is only called "Assets" or the like). Handles KotOR.js built
 * itself (the webkitdirectory tree, the read-only overlay) are refused: they
 * can't be restored as live handles, and cloning the webkitdirectory tree would
 * copy every game file reference into IndexedDB.
 */
export async function persistGameDirectoryHandle(
  gameKey: string,
  handle: FileSystemDirectoryHandle,
  name: string = String(handle?.name || ""),
): Promise<boolean> {
  if (isVirtualGameHandle(handle)) {
    console.warn("persistGameDirectoryHandle: refusing to store an in-memory folder handle");
    return false;
  }
  const key = String(gameKey || "").toLowerCase();
  ConfigClient.set(`Profiles.${key}.directory_name`, name);
  ConfigClient.set(`Profiles.${key}.directory_handle`, handle);
  await set(gameDirectoryHandleIdbKey(key), handle);
  return true;
}

/** The profile's folder access mode; anything but an explicit read-only is read-write. */
export function getGameDirectoryAccess(profile: { directory_access?: unknown } | null | undefined): GameDirectoryAccess {
  return profile?.directory_access === "readonly" ? "readonly" : "readwrite";
}

/**
 * Remember the access mode, the folder's name (shown when Firefox and Safari
 * users pick it again) and a native handle if there is one.
 * A webkitdirectory pick leaves no stored handle behind.
 */
export async function persistGameDirectoryBinding(
  gameKey: string,
  access: GameDirectoryAccess,
  handle: FileSystemDirectoryHandle,
  name: string = String(handle?.name || ""),
): Promise<void> {
  const key = String(gameKey || "").toLowerCase();
  ConfigClient.set(`Profiles.${key}.directory_access`, access);
  ConfigClient.set(`Profiles.${key}.directory_name`, name);
  if (isVirtualGameHandle(handle)) {
    const slot = ConfigClient.options?.Profiles?.[key];
    if (slot && typeof slot === "object") {
      delete slot.directory_handle;
    }
    ConfigClient.save();
    await del(gameDirectoryHandleIdbKey(key));
    return;
  }
  await persistGameDirectoryHandle(key, handle, name);
}

/**
 * The handle the game should read from. Read-write: the stored handle as is.
 * Read-only: the install handle wrapped with the profile's browser storage on
 * top. Already-wrapped handles pass through.
 */
export async function resolveRuntimeDirectoryHandle(
  handle: FileSystemDirectoryHandle | undefined,
  access: GameDirectoryAccess,
  profileKey: string,
): Promise<FileSystemDirectoryHandle | undefined> {
  if (!isUsableDirectoryHandle(handle)) {
    return undefined;
  }
  // Shape check, not instanceof: bundles carry their own copies of the overlay class.
  if (access !== "readonly" || typeof (handle as unknown as Partial<OverlayGameDirectoryHandle>).existsInInstall === "function") {
    return handle;
  }
  const overlay = await createReadOnlyGameRoot(handle as unknown as GameDirectoryHandle, profileKey);
  return overlay as unknown as FileSystemDirectoryHandle;
}

/** A stored folder whose permission lapsed: one click asks the browser again, no picker needed. */
export interface ReconnectableGameDirectory {
  handle: FileSystemDirectoryHandle;
  access: GameDirectoryAccess;
  name: string;
}

function permissionMode(access: GameDirectoryAccess): 'read' | 'readwrite' {
  return access === 'readonly' ? 'read' : 'readwrite';
}

/**
 * The profile's stored native folder when the browser needs to be asked again
 * (permission state `prompt`, e.g. after a restart without "Allow on every
 * visit"). Undefined when there is no stored folder, it was a Firefox / Safari
 * pick, access is still granted, or the browser denied it for good.
 */
export async function getReconnectableGameDirectory(
  profile: { directory_handle?: unknown; directory_access?: unknown; directory_name?: unknown } | null | undefined,
): Promise<ReconnectableGameDirectory | undefined> {
  const handle = profile?.directory_handle;
  if (!isUsableDirectoryHandle(handle) || isVirtualGameHandle(handle)) {
    return undefined;
  }
  if (typeof handle.queryPermission !== "function" || typeof handle.requestPermission !== "function") {
    return undefined;
  }
  const access = getGameDirectoryAccess(profile);
  try {
    const state = await handle.queryPermission({ mode: permissionMode(access) });
    if (state !== "prompt") {
      return undefined;
    }
  } catch {
    return undefined;
  }
  return { handle, access, name: String(profile?.directory_name || handle.name || "") };
}

/** Ask the browser to restore access to a stored folder. Must run inside a click. */
export async function requestGameDirectoryReconnect(target: ReconnectableGameDirectory): Promise<PermissionState> {
  try {
    return await target.handle.requestPermission({ mode: permissionMode(target.access) });
  } catch (e) {
    console.warn("requestGameDirectoryReconnect", e);
    return "denied";
  }
}

export function persistGameDirectoryPath(gameKey: string, directory: string): void {
  const key = String(gameKey || "").toLowerCase();
  ConfigClient.set(`Profiles.${key}.directory`, directory);
}

export async function restoreGameDirectoryHandlesToProfiles(): Promise<void> {
  const profiles = ConfigClient.options?.Profiles;
  if (!profiles || typeof profiles !== "object") {
    return;
  }
  const keys = Object.keys(profiles);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const slot = profiles[key];
    if (!slot || typeof slot !== "object") {
      continue;
    }
    if (isUsableDirectoryHandle(slot.directory_handle)) {
      continue;
    }
    const stored = await get(gameDirectoryHandleIdbKey(key));
    if (stored) {
      slot.directory_handle = stored;
    }
  }
}

export async function clearGameDirectoryBinding(gameKey: string): Promise<void> {
  const key = String(gameKey || "").toLowerCase();
  const slot = ConfigClient.options?.Profiles?.[key];
  if (slot && typeof slot === "object") {
    delete slot.directory;
    delete slot.directory_handle;
    delete slot.directory_access;
    delete slot.directory_name;
  }
  ConfigClient.save();
  await del(gameDirectoryHandleIdbKey(key));
}

export function boundGameDirectoryLabel(profile: {
  directory?: string;
  directory_handle?: { name?: string };
  directory_name?: string;
} | null | undefined, env: "electron" | "browser"): string {
  if (!profile) {
    return "";
  }
  if (env === "electron") {
    return String(profile.directory || "");
  }
  return profile.directory_handle ? String(profile.directory_name || profile.directory_handle.name || "") : "";
}

export function hasBoundGameDirectory(profile: {
  directory?: string;
  directory_handle?: unknown;
} | null | undefined, env: "electron" | "browser"): boolean {
  if (env === "electron") {
    return !!profile?.directory;
  }
  return !!profile?.directory_handle;
}
