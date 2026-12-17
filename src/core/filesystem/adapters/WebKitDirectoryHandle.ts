/**
 * Read-only directory handles over the files a `<input webkitdirectory>` picker
 * returns. Used where `showDirectoryPicker` is missing (Firefox, Safari).
 *
 * Files are the browser's own `File` objects: nothing is copied, and
 * `GameFileSystem.read` slices them exactly as it does native files. Lookups are
 * case-insensitive and always return the same handle instance, because the read
 * caches are keyed on handle identity.
 *
 * @file WebKitDirectoryHandle.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { domError, VIRTUAL_GAME_HANDLE } from "@core/filesystem/handles/GameHandles";

export class WebKitFileHandle {
  readonly kind = 'file' as const;
  readonly [VIRTUAL_GAME_HANDLE] = true;

  constructor(private readonly file: File, readonly name: string = file.name) {}

  async getFile(): Promise<File> {
    return this.file;
  }

  async isSameEntry(other: unknown): Promise<boolean> {
    return other === this;
  }
}

export class WebKitDirectoryHandle {
  readonly kind = 'directory' as const;
  readonly [VIRTUAL_GAME_HANDLE] = true;
  readonly directories = new Map<string, WebKitDirectoryHandle>();
  readonly files = new Map<string, WebKitFileHandle>();

  constructor(readonly name: string) {}

  async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<WebKitDirectoryHandle> {
    const handle = this.directories.get(String(name).toLowerCase());
    if(handle) return handle;
    if(this.files.has(String(name).toLowerCase())){
      throw domError('TypeMismatchError', `${name} is a file`);
    }
    if(options?.create){
      throw domError('NotAllowedError', `The game folder is read-only: ${name}`);
    }
    throw domError('NotFoundError', name);
  }

  async getFileHandle(name: string, options?: { create?: boolean }): Promise<WebKitFileHandle> {
    const handle = this.files.get(String(name).toLowerCase());
    if(handle) return handle;
    if(this.directories.has(String(name).toLowerCase())){
      throw domError('TypeMismatchError', `${name} is a directory`);
    }
    if(options?.create){
      throw domError('NotAllowedError', `The game folder is read-only: ${name}`);
    }
    throw domError('NotFoundError', name);
  }

  async removeEntry(name: string): Promise<void> {
    throw domError('NotAllowedError', `The game folder is read-only: ${name}`);
  }

  async *values(): AsyncIterableIterator<WebKitDirectoryHandle | WebKitFileHandle> {
    yield* this.directories.values();
    yield* this.files.values();
  }

  async *keys(): AsyncIterableIterator<string> {
    for await (const entry of this.values()) yield entry.name;
  }

  async *entries(): AsyncIterableIterator<[string, WebKitDirectoryHandle | WebKitFileHandle]> {
    for await (const entry of this.values()) yield [entry.name, entry];
  }

  async queryPermission(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState> {
    return descriptor?.mode === 'readwrite' ? 'denied' : 'granted';
  }

  async requestPermission(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState> {
    return this.queryPermission(descriptor);
  }

  async isSameEntry(other: unknown): Promise<boolean> {
    return other === this;
  }

  /** Count of files below this directory. */
  countFiles(): number {
    let count = this.files.size;
    for(const dir of this.directories.values()) count += dir.countFiles();
    return count;
  }
}

/** The minimum of `File` the tree builder reads. */
export interface WebKitPickedFile {
  readonly name: string;
  readonly webkitRelativePath: string;
}

function splitRelative(file: WebKitPickedFile): string[] {
  const rel = String(file.webkitRelativePath || file.name || '').replace(/\\/g, '/');
  return rel.split('/').filter(Boolean);
}

/**
 * The path segments (below the picked folder) of the game root: the shallowest
 * folder holding `chitin.key`. The user may have picked the install itself or
 * the folder one level above it. Undefined when there is no chitin.key.
 */
export function findGameRootPrefix(files: ArrayLike<WebKitPickedFile>): string[] | undefined {
  let best: string[] | undefined;
  for(let i = 0; i < files.length; i++){
    const parts = splitRelative(files[i]);
    if(!parts.length || parts[parts.length - 1].toLowerCase() !== 'chitin.key') continue;
    // parts[0] is the picked folder itself.
    const prefix = parts.slice(1, -1);
    if(prefix.length > 1) continue;
    if(!best || prefix.length < best.length) best = prefix;
  }
  return best;
}

/**
 * Build a directory tree from a webkitdirectory file list, rooted at the
 * folder that holds chitin.key. Returns undefined if there is no chitin.key.
 */
export function buildWebKitGameDirectory(files: ArrayLike<WebKitPickedFile>): WebKitDirectoryHandle | undefined {
  const prefix = findGameRootPrefix(files);
  if(!prefix) return undefined;
  const lowerPrefix = prefix.map((p) => p.toLowerCase());

  let rootName = '';
  const root = new WebKitDirectoryHandle('');
  for(let i = 0; i < files.length; i++){
    const parts = splitRelative(files[i]);
    if(parts.length < 2) continue;
    const below = parts.slice(1);
    let matches = below.length > lowerPrefix.length;
    for(let p = 0; matches && p < lowerPrefix.length; p++){
      if(below[p].toLowerCase() !== lowerPrefix[p]) matches = false;
    }
    if(!matches) continue;
    if(!rootName) rootName = prefix.length ? prefix[prefix.length - 1] : parts[0];

    const segments = below.slice(lowerPrefix.length);
    const fileName = segments.pop() as string;
    let dir = root;
    for(const segment of segments){
      const key = segment.toLowerCase();
      let next = dir.directories.get(key);
      if(!next){
        next = new WebKitDirectoryHandle(segment);
        dir.directories.set(key, next);
      }
      dir = next;
    }
    const key = fileName.toLowerCase();
    if(!dir.files.has(key)){
      dir.files.set(key, new WebKitFileHandle(files[i] as File, fileName));
    }
  }
  (root as { name: string }).name = rootName;
  return root;
}
