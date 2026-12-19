/**
 * A folder kept in memory for the page's lifetime, for scratch files the game
 * rebuilds on every load (read-only mode's `gameinprogress/`).
 *
 * Browser storage (OPFS) pays a fixed cost per file operation, and in Firefox
 * that cost is tens of milliseconds per create, write, close and delete, so a
 * folder rewritten wholesale on each load belongs in memory instead.
 *
 * Files come back as real `File` objects, so `GameFileSystem.read` slices them
 * like any other file. Lookups are case-insensitive, keep the name a file was
 * first written under, and return the same handle each time.
 *
 * @file MemoryGameDirectoryHandle.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { domError, VIRTUAL_GAME_HANDLE } from "@core/filesystem/handles/GameHandles";

type WritableData = BufferSource | Blob | string | { type: 'write'; data: BufferSource | Blob | string };

async function toBytes(data: WritableData): Promise<Uint8Array> {
  if(data && typeof data === 'object' && 'type' in data && (data as any).type === 'write') return toBytes((data as any).data);
  if(typeof data === 'string') return new TextEncoder().encode(data);
  if(data instanceof ArrayBuffer) return new Uint8Array(data.slice(0));
  if(ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
  if(data && typeof (data as Blob).arrayBuffer === 'function') return new Uint8Array(await (data as Blob).arrayBuffer());
  throw new TypeError('Unsupported data for a memory file');
}

/** Writes are buffered and land on close, like a FileSystemWritableFileStream. */
export class MemoryWritableFileStream {
  private chunks: Uint8Array[] = [];
  private closed = false;

  constructor(private readonly commit: (bytes: Uint8Array) => void) {}

  async write(data: WritableData): Promise<void> {
    if(this.closed) throw new TypeError('The stream is closed');
    this.chunks.push(await toBytes(data));
  }

  async close(): Promise<void> {
    if(this.closed) return;
    this.closed = true;
    let size = 0;
    for(const chunk of this.chunks) size += chunk.byteLength;
    const bytes = new Uint8Array(size);
    let offset = 0;
    for(const chunk of this.chunks){
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    this.chunks = [];
    this.commit(bytes);
  }

  async abort(): Promise<void> {
    this.closed = true;
    this.chunks = [];
  }
}

export class MemoryGameFileHandle {
  readonly kind = 'file' as const;
  readonly [VIRTUAL_GAME_HANDLE] = true;
  private file: File;

  constructor(readonly name: string) {
    this.file = new File([], name);
  }

  async getFile(): Promise<File> {
    return this.file;
  }

  async createWritable(): Promise<MemoryWritableFileStream> {
    return new MemoryWritableFileStream((bytes) => {
      this.file = new File([bytes as BlobPart], this.name);
    });
  }

  async isSameEntry(other: unknown): Promise<boolean> {
    return other === this;
  }
}

export class MemoryGameDirectoryHandle {
  readonly kind = 'directory' as const;
  readonly [VIRTUAL_GAME_HANDLE] = true;
  private readonly directories = new Map<string, MemoryGameDirectoryHandle>();
  private readonly files = new Map<string, MemoryGameFileHandle>();

  constructor(readonly name: string) {}

  async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<MemoryGameDirectoryHandle> {
    const key = String(name).toLowerCase();
    const existing = this.directories.get(key);
    if(existing) return existing;
    if(this.files.has(key)) throw domError('TypeMismatchError', `${name} is a file`);
    if(!options?.create) throw domError('NotFoundError', name);
    const created = new MemoryGameDirectoryHandle(name);
    this.directories.set(key, created);
    return created;
  }

  async getFileHandle(name: string, options?: { create?: boolean }): Promise<MemoryGameFileHandle> {
    const key = String(name).toLowerCase();
    const existing = this.files.get(key);
    if(existing) return existing;
    if(this.directories.has(key)) throw domError('TypeMismatchError', `${name} is a directory`);
    if(!options?.create) throw domError('NotFoundError', name);
    const created = new MemoryGameFileHandle(name);
    this.files.set(key, created);
    return created;
  }

  async removeEntry(name: string, options?: { recursive?: boolean }): Promise<void> {
    const key = String(name).toLowerCase();
    if(this.files.delete(key)) return;
    const dir = this.directories.get(key);
    if(!dir) throw domError('NotFoundError', name);
    if(!options?.recursive && (dir.directories.size || dir.files.size)){
      throw domError('InvalidModificationError', `${name} is not empty`);
    }
    this.directories.delete(key);
  }

  async *values(): AsyncIterableIterator<MemoryGameDirectoryHandle | MemoryGameFileHandle> {
    yield* [...this.directories.values()];
    yield* [...this.files.values()];
  }

  async *keys(): AsyncIterableIterator<string> {
    for await (const entry of this.values()) yield entry.name;
  }

  async *entries(): AsyncIterableIterator<[string, MemoryGameDirectoryHandle | MemoryGameFileHandle]> {
    for await (const entry of this.values()) yield [entry.name, entry];
  }

  async queryPermission(): Promise<PermissionState> {
    return 'granted';
  }

  async requestPermission(): Promise<PermissionState> {
    return 'granted';
  }

  async isSameEntry(other: unknown): Promise<boolean> {
    return other === this;
  }
}
