/**
 * Read-only game folder with a writable layer on top.
 *
 * The install folder (a native handle opened in read mode, or the
 * webkitdirectory tree) is the lower layer and is never written. The upper
 * layer is a folder in the browser's private storage (OPFS) that mirrors the
 * install's relative paths. Lookups check the upper layer first; everything the
 * game writes goes to the upper layer, but only on the paths the game runtime
 * writes, so a bug can't quietly shadow game data:
 *
 * - `gameinprogress/**` (upper layer only: an install's copy is hidden)
 * - `Saves/**` (install saves are listed and can be loaded, but not deleted)
 * - screenshots at the root: `KotOR0001.tga`, `K2_00001.tga`
 *
 * @file OverlayGameDirectoryHandle.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { domError, GameDirectoryHandle, GameFileHandle, VIRTUAL_GAME_HANDLE } from "@core/filesystem/handles/GameHandles";

type AnyDir = GameDirectoryHandle;
type AnyEntry = GameDirectoryHandle | GameFileHandle;

const SCREENSHOT_RE = /^(kotor\d{4}|k2_\d{5})\.tga$/i;

/** Top-level folders whose install copy is hidden: the upper layer owns them outright. */
const UPPER_ONLY_ROOTS = new Set(['gameinprogress']);
/** Top-level folders the game may write below. */
const WRITABLE_ROOTS = new Set(['gameinprogress', 'saves']);

/** May the game create or replace this path (relative to the game root)? */
export function isOverlayWritablePath(segments: string[], kind: 'file' | 'directory'): boolean {
  if(!segments.length) return false;
  const top = segments[0].toLowerCase();
  if(WRITABLE_ROOTS.has(top)) return true;
  return segments.length === 1 && kind === 'file' && SCREENSHOT_RE.test(segments[0]);
}

function isUpperOnlyPath(segments: string[]): boolean {
  return segments.length > 0 && UPPER_ONLY_ROOTS.has(segments[0].toLowerCase());
}

/** Exact lookup first, then a case-insensitive scan (OPFS and native handles are case-sensitive). */
async function findEntry(dir: AnyDir | undefined, name: string, kind: 'file' | 'directory'): Promise<AnyEntry | undefined> {
  if(!dir) return undefined;
  try{
    return kind === 'file'
      ? await dir.getFileHandle(name, { create: false })
      : await dir.getDirectoryHandle(name, { create: false });
  }catch{
    // fall through to the scan
  }
  const want = name.toLowerCase();
  try{
    for await (const entry of dir.values()){
      if(entry.kind === kind && entry.name.toLowerCase() === want){
        return kind === 'file'
          ? await dir.getFileHandle(entry.name, { create: false })
          : await dir.getDirectoryHandle(entry.name, { create: false });
      }
    }
  }catch{
    // An unreadable layer has nothing to offer.
  }
  return undefined;
}

export class OverlayGameDirectoryHandle {
  readonly kind = 'directory' as const;
  readonly [VIRTUAL_GAME_HANDLE] = true;
  private readonly children = new Map<string, OverlayGameDirectoryHandle>();

  private constructor(
    readonly name: string,
    private readonly segments: string[],
    private lower: AnyDir | undefined,
    private upper: AnyDir | undefined,
    private readonly parent: OverlayGameDirectoryHandle | undefined,
  ) {}

  /** The overlay root over an install folder and a writable storage folder. */
  static create(install: AnyDir, storage: AnyDir): OverlayGameDirectoryHandle {
    return new OverlayGameDirectoryHandle(install.name, [], install, storage, undefined);
  }

  /** The read-only install layer this overlay was built on. */
  get installHandle(): AnyDir | undefined {
    return this.lower;
  }

  private childSegments(name: string): string[] {
    return [...this.segments, name];
  }

  private async ensureUpper(): Promise<AnyDir> {
    if(this.upper) return this.upper;
    if(!this.parent) throw domError('NotAllowedError', 'No writable storage for the game folder');
    const parentUpper = await this.parent.ensureUpper();
    const existing = await findEntry(parentUpper, this.name, 'directory') as AnyDir | undefined;
    this.upper = existing ?? await parentUpper.getDirectoryHandle(this.name, { create: true });
    return this.upper;
  }

  async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<OverlayGameDirectoryHandle> {
    const key = String(name).toLowerCase();
    const cached = this.children.get(key);
    if(cached) return cached;

    const segments = this.childSegments(name);
    const upper = await findEntry(this.upper, name, 'directory') as AnyDir | undefined;
    const lower = isUpperOnlyPath(segments) ? undefined : await findEntry(this.lower, name, 'directory') as AnyDir | undefined;

    let resolvedUpper = upper;
    if(!upper && !lower){
      if(!options?.create){
        throw domError('NotFoundError', `Not found in the game folder: ${segments.join('/')}`);
      }
      if(!isOverlayWritablePath(segments, 'directory')){
        throw domError('NotAllowedError', `Read-only game folder: ${segments.join('/')}`);
      }
      const parentUpper = await this.ensureUpper();
      resolvedUpper = await parentUpper.getDirectoryHandle(name, { create: true });
    }

    const childName = upper?.name ?? lower?.name ?? name;
    const child = new OverlayGameDirectoryHandle(childName, segments, lower, resolvedUpper, this);
    this.children.set(key, child);
    return child;
  }

  async getFileHandle(name: string, options?: { create?: boolean }): Promise<GameFileHandle> {
    const segments = this.childSegments(name);
    const upper = await findEntry(this.upper, name, 'file') as GameFileHandle | undefined;
    if(upper) return upper;

    const lower = isUpperOnlyPath(segments) ? undefined : await findEntry(this.lower, name, 'file') as GameFileHandle | undefined;
    if(lower && !options?.create) return lower;

    if(!options?.create){
      throw domError('NotFoundError', `Not found in the game folder: ${segments.join('/')}`);
    }
    if(!isOverlayWritablePath(segments, 'file')){
      throw domError('NotAllowedError', `Read-only game folder: ${segments.join('/')}`);
    }
    // New file, or a writable copy over an install file of the same name.
    const parentUpper = await this.ensureUpper();
    return await parentUpper.getFileHandle(lower?.name ?? name, { create: true });
  }

  async removeEntry(name: string, options?: { recursive?: boolean }): Promise<void> {
    const segments = this.childSegments(name);
    const key = String(name).toLowerCase();
    const upperOnly = isUpperOnlyPath(segments);
    const upper = (await findEntry(this.upper, name, 'file')) ?? (await findEntry(this.upper, name, 'directory'));
    const lower = upperOnly ? undefined :
      ((await findEntry(this.lower, name, 'file')) ?? (await findEntry(this.lower, name, 'directory')));

    if(upper && this.upper?.removeEntry){
      await this.upper.removeEntry(upper.name, options);
      this.children.delete(key);
    }
    if(lower){
      throw domError('NotAllowedError', `Can't remove ${segments.join('/')}: it is in the read-only game folder`);
    }
    if(!upper){
      throw domError('NotFoundError', `Not found in the game folder: ${segments.join('/')}`);
    }
  }

  async *values(): AsyncIterableIterator<OverlayGameDirectoryHandle | GameFileHandle> {
    const seen = new Set<string>();
    const layers: AnyDir[] = [];
    if(this.upper) layers.push(this.upper);
    if(this.lower) layers.push(this.lower);
    for(const layer of layers){
      const hideUpperOnly = layer === this.lower;
      const entries: AnyEntry[] = [];
      try{
        for await (const entry of layer.values()) entries.push(entry);
      }catch{
        continue;
      }
      for(const entry of entries){
        const key = entry.kind + ':' + entry.name.toLowerCase();
        if(seen.has(key)) continue;
        if(hideUpperOnly && isUpperOnlyPath(this.childSegments(entry.name))) continue;
        seen.add(key);
        if(entry.kind === 'directory'){
          yield await this.getDirectoryHandle(entry.name);
        }else{
          yield entry as GameFileHandle;
        }
      }
    }
  }

  async *keys(): AsyncIterableIterator<string> {
    for await (const entry of this.values()) yield entry.name;
  }

  async *entries(): AsyncIterableIterator<[string, OverlayGameDirectoryHandle | GameFileHandle]> {
    for await (const entry of this.values()) yield [entry.name, entry];
  }

  /** Writes land in browser storage, so the overlay only needs read access to the install. */
  async queryPermission(): Promise<PermissionState> {
    const root = this.rootInstall();
    return root?.queryPermission ? root.queryPermission({ mode: 'read' }) : 'granted';
  }

  async requestPermission(): Promise<PermissionState> {
    const root = this.rootInstall();
    return root?.requestPermission ? root.requestPermission({ mode: 'read' }) : 'granted';
  }

  async isSameEntry(other: unknown): Promise<boolean> {
    return other === this;
  }

  /**
   * True when a path (relative to this folder) exists in the read-only install
   * layer, so it can't be removed. Hidden install paths (gameinprogress) don't count.
   */
  async existsInInstall(relativePath: string): Promise<boolean> {
    const parts = String(relativePath || '').replace(/\\/g, '/').split('/').filter(Boolean);
    if(!parts.length) return !!this.lower;
    if(isUpperOnlyPath([...this.segments, ...parts])) return false;
    let dir = this.lower;
    for(let i = 0; i < parts.length; i++){
      if(!dir) return false;
      const last = i === parts.length - 1;
      const next = (await findEntry(dir, parts[i], 'directory')) ?? (last ? await findEntry(dir, parts[i], 'file') : undefined);
      if(!next) return false;
      if(last) return true;
      dir = next as AnyDir;
    }
    return false;
  }

  private rootInstall(): AnyDir | undefined {
    let node: OverlayGameDirectoryHandle = this;
    while(node.parent) node = node.parent;
    return node.lower;
  }
}
