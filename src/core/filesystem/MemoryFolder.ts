import * as path from "path";

/** An open file of a MemoryFolder: what GameFileSystem.open hands out for one. */
export class MemoryFile {
  constructor(readonly name: string, readonly bytes: Uint8Array){}
}

/**
 * A folder of the game directory that lives in memory only: files written
 * under it never reach the disk, and it is gone when the page closes. Names
 * are matched without regard to case, as the game's folders are.
 */
export class MemoryFolder {
  readonly #prefix: string;
  readonly #files = new Map<string, MemoryFile>();

  constructor(readonly name: string){
    this.#prefix = MemoryFolder.key(name) + '/';
  }

  static key(filepath: string): string {
    return String(filepath ?? '').replace(/\\/g, '/').split('/').filter((part) => part && part !== '.').join('/').toLowerCase();
  }

  isRoot(filepath: string): boolean {
    return MemoryFolder.key(filepath) + '/' === this.#prefix;
  }

  contains(filepath: string): boolean {
    return (MemoryFolder.key(filepath) + '/').startsWith(this.#prefix);
  }

  get(filepath: string): MemoryFile | undefined {
    return this.#files.get(MemoryFolder.key(filepath));
  }

  /** Keeps a copy: the caller may reuse its buffer. */
  set(filepath: string, bytes: Uint8Array): void {
    this.#files.set(MemoryFolder.key(filepath), new MemoryFile(path.basename(filepath.replace(/\\/g, '/')), bytes.slice()));
  }

  delete(filepath: string): boolean {
    return this.#files.delete(MemoryFolder.key(filepath));
  }

  clear(): void {
    this.#files.clear();
  }

  /** Paths relative to the game directory, as GameFileSystem.readdir gives them. */
  list(): string[] {
    return [...this.#files.values()].map((file) => path.join(this.name, file.name));
  }
}
