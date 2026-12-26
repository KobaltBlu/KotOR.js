import { isMissingPathError } from "@core/filesystem/GameFileSystem";
import { writeFileSafely } from "@core/filesystem/writeFileSafely";
import { isPickedFile } from "@apps/forge/helpers/browserFiles";
import * as fs from "fs";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { FileLocationType } from "@apps/forge/enum/FileLocationType";
import { EditorFileOptions } from "@apps/forge/interfaces/EditorFileOptions";
import { pathParse } from "@apps/forge/helpers/PathParse";
import { EventListenerModel } from "@apps/forge/EventListenerModel";
import * as KotOR from "@/KotOR";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { EditorFileProtocol } from "@apps/forge/enum/EditorFileProtocol";

export type EditorFileEventListenerTypes =
  'onNameChanged'|'onSaveStateChanged'|'onSaved'

export interface EditorFileEventListeners {
  onNameChanged: Function[],
  onSaveStateChanged: Function[],
  onSaved: Function[],
}

/** A file as kept between sessions (see {@link EditorFile.toStored}). */
export interface StoredEditorFile extends EditorFileOptions {
  isBlueprint?: boolean;
  /** `buffer` holds edits that were never saved. */
  unsaved?: boolean;
  /** What the file on disk was when it was opened, to tell later whether it has changed. */
  onDisk?: string;
  onDisk2?: string;
}

/** Short enough to keep, and different when the bytes are. */
function fingerprint(data: Uint8Array): string {
  let a = 0x811c9dc5;
  let b = 5381;
  for(let i = 0; i < data.length; i++){
    a = Math.imul(a ^ data[i], 0x01000193);
    b = (Math.imul(b, 33) + data[i]) | 0;
  }
  return `${data.length}.${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
}

export interface EditorFileReadResponse {
  buffer: Uint8Array;
  buffer2?: Uint8Array;
}

/**
 * Forge resolves resources via self-describing **reference URIs** (not raw OS paths everywhere).
 *
 * **Output:** Call {@link EditorFile.toReferenceURI} for stable equality and `.forge/settings.json` `open_files`.
 * **Input:** Prefer {@link EditorFile.fromReference} / {@link EditorFile.revive}.
 *
 * **`getPath`** returns a shorthand (bare relative fragment or legacy `archive?res.ext`). Use `toReferenceURI` for persistence and dedupe.
 */
export class EditorFile extends EventListenerModel {

  protocol: EditorFileProtocol;

  //handle - is for file handling inside the web environment
  handle?: FileSystemFileHandle;
  handle2?: FileSystemFileHandle; //for dual file types like mdl/mdx
  useGameFileSystem: boolean = false;
  useProjectFileSystem: boolean = false;
  useSystemFileSystem: boolean = false;
  trackRecent: boolean = true;

  buffer: Uint8Array = new Uint8Array(0);
  buffer2?: Uint8Array; //for dual file types like mdl/mdx
  /**
   * Set when the path ends with `.mdl.ascii`: Aurora MDL as text only (no `.mdx`).
   * Skips paired MDX loading in {@link readFile}.
   */
  mdlAsciiOnly: boolean = false;
  gffObject?: KotOR.GFFObject;
  isBlueprint: boolean = false;
  
  path: any;
  path2: any; //for dual file types like mdl/mdx
  archive_path: any;
  archive_path2: any; //for dual file types like mdl/mdx

  location: any;
  _unsaved_changes: any;
  _resref: any;
  _reskey: any;
  _ext: any;

  /** The bytes as last read or written, to tell them from edits an editor put in `buffer`. */
  #syncedBuffer?: Uint8Array;
  /** The file on disk as last read or written ({@link fingerprint}), and its pair. Unset when it wasn't. */
  #onDisk?: string;
  #onDisk2?: string;
  /** Counts edits, so a save can tell whether more were made while it was writing. */
  #edits: number = 0;

  /** Told of every edit and save, whichever tab the file is in. */
  static onChanged?: (file: EditorFile) => void;

  get unsaved_changes(){
    return this._unsaved_changes;
  };

  set unsaved_changes(value){
    if(value) this.#edits++;
    this._unsaved_changes = !!value;
    this.processEventListener<EditorFileEventListenerTypes>('onSaveStateChanged', [this]);
    EditorFile.onChanged?.(this);
    if(!this.unsaved_changes && this.trackRecent) ForgeState.addRecentFile(this);
  }

  get resref(){
    return this._resref;
  }

  set resref(value){
    this._resref = value;
    this.processEventListener<EditorFileEventListenerTypes>('onNameChanged', [this]);
  }

  get reskey(){
    return this._reskey;
  }

  set reskey(value){
    // console.log('reskey', value);
    this._reskey = value;
    this._ext = KotOR.ResourceTypes.getKeyByValue(this.reskey);
    this.processEventListener<EditorFileEventListenerTypes>('onNameChanged', [this]);
  }

  get ext(){
    return this._ext;
  }

  set ext(value){
    // console.log('ext', value);
    this._ext = value;
    this._reskey = KotOR.ResourceTypes[value];
    this.processEventListener<EditorFileEventListenerTypes>('onNameChanged', [this]);
  }

  constructor( options: EditorFileOptions = {} ){
    super();
    options = Object.assign({
      path: null,
      path2: null,
      handle: this.handle,
      handle2: this.handle2,
      buffer: [],
      buffer2: [],
      resref: null,
      reskey: null,
      ext: null,
      archive_path: null,
      location: FileLocationType.OTHER,
      useGameFileSystem: false,
      useProjectFileSystem: false,
      useSystemFileSystem: false,
    }, options);

    // Captured before the reskey/ext setters cross-trample each other; used as
    // a last-resort fallback so non-engine extensions (tsv, bat, ps1,...) are
    // not lost when ResourceTypes has no entry for them.
    const rawOptionsExt = typeof options.ext === 'string' && options.ext.length
      ? options.ext.toLowerCase()
      : null;

    this.buffer = options.buffer instanceof Uint8Array ? options.buffer : new Uint8Array(0);
    this.buffer2 = options.buffer2 instanceof Uint8Array ? options.buffer2 : new Uint8Array(0);
    this.mdlAsciiOnly = !!options.mdlAsciiOnly;
    this.path = options.path;
    // Read as it is, unlike `path`, which setPath takes apart.
    this.path2 = typeof options.path2 === 'string'
      ? options.path2.replace(/^file:\/\/\/(?=[a-z]:)|^file:\/\/(?=\/)/i, '')
      : options.path2;
    this.ext = options.ext;
    this.resref = options.resref;
    this.reskey = options.reskey;
    this.archive_path = options.archive_path;
    this.location = options.location;
    this.handle = options.handle;
    this.handle2 = options.handle2;
    this.useGameFileSystem = !!options.useGameFileSystem;
    this.useProjectFileSystem = !!options.useProjectFileSystem;
    this.useSystemFileSystem = !!options.useSystemFileSystem;
    this.trackRecent = options.trackRecent !== false;

    if(!this.ext && this.reskey){
      this.ext = KotOR.ResourceTypes.getKeyByValue(this.reskey);
    }
    if(!this.ext && rawOptionsExt){
      this.ext = rawOptionsExt;
    }

    this.setPath(this.path);

    if(!this.ext && this.reskey){
      this.ext = KotOR.ResourceTypes.getKeyByValue(this.reskey);
    }
    if(!this.ext && rawOptionsExt){
      this.ext = rawOptionsExt;
    }

    // Only mark in-memory/untitled files dirty by default.
    // Files loaded from disk/archive should start clean.
    const isUntitledInMemoryFile =
      this.location == FileLocationType.OTHER &&
      !this.path &&
      !this.archive_path &&
      !this.handle;
    this.#syncedBuffer = this.buffer;
    this.unsaved_changes = isUntitledInMemoryFile;

  }

  /** True when the bytes can be read again from where the file lives. */
  canReread(): boolean {
    return !!(
      this.archive_path
      || this.useProjectFileSystem
      || this.useGameFileSystem
      || (this.handle && !isPickedFile(this.handle))
      || (this.path && KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.ELECTRON)
    );
  }

  /** Where the edits stand now. Take it before writing, and give it to `markSaved` after. */
  get edits(): number {
    return this.#edits;
  }

  /** The state as of `edits` has been written. Anything edited since is still unsaved. */
  markSaved(edits: number): void {
    if(edits === this.#edits) this.unsaved_changes = false;
  }

  /** True when `buffer` holds edits that are not saved anywhere else. */
  bufferHoldsEdits(): boolean {
    return !!this.unsaved_changes && !!this.buffer?.length && this.buffer !== this.#syncedBuffer;
  }

  /**
   * What to remember about this file between sessions: where it is, not what
   * was in it, so it reopens as it is on disk. The bytes are kept only when
   * they exist nowhere else.
   */
  toStored(options: { keepEdits?: boolean } = {}): StoredEditorFile {
    const edits = !!options.keepEdits && this.bufferHoldsEdits();
    const keepBytes = edits || !this.canReread();
    const lonePair = !!this.buffer2?.length && !this.handle2
      && !this.archive_path && !this.useProjectFileSystem && !this.useGameFileSystem
      && KotOR.ApplicationProfile.ENV != KotOR.ApplicationEnvironment.ELECTRON;
    return {
      path: this.toReferenceURI() ?? this.path ?? undefined,
      path2: this.path2 ?? undefined,
      handle: isPickedFile(this.handle) ? undefined : this.handle,
      handle2: isPickedFile(this.handle2) ? undefined : this.handle2,
      archive_path: this.archive_path ?? undefined,
      resref: this.resref ?? undefined,
      reskey: this.reskey ?? undefined,
      ext: this.ext ?? undefined,
      mdlAsciiOnly: this.mdlAsciiOnly,
      isBlueprint: this.isBlueprint,
      useGameFileSystem: this.useGameFileSystem,
      useProjectFileSystem: this.useProjectFileSystem,
      useSystemFileSystem: this.useSystemFileSystem,
      ...(keepBytes ? { buffer: this.buffer } : {}),
      ...((keepBytes || lonePair) && this.buffer2 ? { buffer2: this.buffer2 } : {}),
      ...(edits ? { unsaved: true } : {}),
      ...(this.#onDisk ? { onDisk: this.#onDisk } : {}),
      ...(this.#onDisk2 ? { onDisk2: this.#onDisk2 } : {}),
    };
  }

  /** An entry for the recent files list: a separate file object, so later edits never reach it. */
  toRecentEntry(): EditorFile {
    return EditorFile.revive({ ...this.toStored(), trackRecent: false });
  }

  /**
   * Point this file at where it was just saved. Everything about where it came
   * from (an archive, the game or project folder) is dropped, so the next save
   * goes to the new place. `edits` is where they stood when `buffer` was made.
   */
  retarget(saved: {
    path: string;
    path2?: string;
    handle?: FileSystemFileHandle;
    handle2?: FileSystemFileHandle;
    buffer: Uint8Array;
    buffer2?: Uint8Array;
    edits?: number;
  }): void {
    const ext = this.ext;
    const edited = saved.edits !== undefined && saved.edits !== this.#edits;
    this.archive_path = undefined;
    this.archive_path2 = undefined;
    this.useGameFileSystem = false;
    this.useProjectFileSystem = false;
    this.useSystemFileSystem = false;
    this.mdlAsciiOnly = false;
    this.handle = saved.handle as FileSystemFileHandle;
    this.handle2 = saved.handle2 as FileSystemFileHandle;
    this.path2 = saved.path2;
    // The new name decides the type: a table saved as .csv stays CSV next time.
    this.reskey = undefined;
    this.setPath(saved.path);
    if(!this.ext) this.ext = ext;
    if(!edited) this.buffer = saved.buffer;
    this.buffer2 = saved.buffer2;
    this.#syncedBuffer = saved.buffer;
    this.#onDisk = fingerprint(saved.buffer);
    this.#onDisk2 = saved.buffer2?.length ? fingerprint(saved.buffer2) : undefined;
    this.unsaved_changes = edited;
  }

  /** Whether saving can write it back where it came from: not out of an archive, and not new. */
  hasPlace(): boolean {
    if(this.archive_path || this.archive_path2) return false;
    if(this.handle) return true;
    if(!this.path) return false;
    return !!this.useProjectFileSystem || !!this.useGameFileSystem
      || KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.ELECTRON;
  }

  /** From here on it is this file of the open project. It still has to be written. */
  moveToProject(path: string): void {
    const { buffer, buffer2 } = this;
    this.retarget({ path: EditorFile.referenceURIForProjectRelative(path), buffer, buffer2 });
    this.useProjectFileSystem = true;
    this.#onDisk = undefined;
    this.#onDisk2 = undefined;
    this.unsaved_changes = true;
  }

  setGFFObject(gffObject: KotOR.GFFObject){
    this.gffObject = gffObject;
  }

  setPath(filepath: string){
    this.path = filepath;
    if(typeof this.path === 'string'){
      this.path = filepath.replace(/\\/g, "/");
      const hasProtocol = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(this.path);
      const parsedURL = hasProtocol ? new URL(this.path) : null;
      const searchParams = parsedURL ? parsedURL.searchParams : new URLSearchParams();

      this.protocol = (parsedURL ? parsedURL.protocol : EditorFileProtocol.FILE) as EditorFileProtocol;
      let pathname = (parsedURL ? parsedURL.pathname : this.path).replace(/%20/g, " ");
      try {
        pathname = decodeURIComponent(pathname);
      } catch {
        // keep the partially decoded path
      }

      //remove excess slashes on both ends
      pathname = pathname.replace(/^\/+|\/+$/g, '');

      // file://game.dir/Saves/... puts the virtual root in URL.hostname, not pathname.
      // Read from the text, since Firefox leaves the host out of file: addresses.
      const virtualHost = (/^[^:]+:\/\/([^/?#]*)/.exec(this.path)?.[1] || '').toLowerCase();
      // A path that says where it is replaces whatever the file was before; a
      // bare relative one keeps the folder its flags name.
      const saysWhere = parsedURL
        ? this.protocol === EditorFileProtocol.FILE || /^(game|project|system)\.dir$/.test(virtualHost)
        : /^[a-zA-Z]:\//.test(this.path);
      if(saysWhere){
        this.useGameFileSystem = false;
        this.useProjectFileSystem = false;
        this.useSystemFileSystem = false;
      }
      if(virtualHost === 'game.dir' || pathname.toLowerCase().indexOf('game.dir') >= 0){
        pathname = pathname.replace(/game\.dir/ig, '').replace(/^\/+|\/+$/g, '');
        this.useGameFileSystem = true;
      }

      if(virtualHost === 'project.dir' || pathname.toLowerCase().indexOf('project.dir') >= 0){
        pathname = pathname.replace(/project\.dir/ig, '').replace(/^\/+|\/+$/g, '');
        this.useProjectFileSystem = true;
      }

      if(virtualHost === 'system.dir' || pathname.toLowerCase().indexOf('system.dir') >= 0){
        pathname = pathname.replace(/system\.dir/ig, '').replace(/^\/+|\/+$/g, '');
        this.useSystemFileSystem = true;
      }
      pathname = pathname.replace(/^\/+|\/+$/g, '');

      const path_obj = pathParse(pathname);
      switch(this.protocol){
        case EditorFileProtocol.BIF:
        case EditorFileProtocol.ERF:
        case EditorFileProtocol.MOD:
        case EditorFileProtocol.RIM:
        case EditorFileProtocol.ZIP:
        case EditorFileProtocol._7ZIP:
          this.location = FileLocationType.ARCHIVE;
          this.archive_path = pathname;

          if(searchParams.has('resref')){
            this.resref = searchParams.get('resref');
          }

          if(searchParams.has('restype')){
            const ext = searchParams.get('restype') as string;
            this.ext = KotOR.ResourceTypes.getKeyByValue( ext );

            if(!this.reskey){
              this.reskey = KotOR.ResourceTypes[ext];
            }
          }

        break;
        case EditorFileProtocol.FILE:
          this.location = FileLocationType.LOCAL;
          this.path = pathname;
          this.resref = path_obj.name;
          if (path_obj.ext === "mdl.ascii") {
            this.mdlAsciiOnly = true;
            this.reskey = KotOR.ResourceTypes.mdl;
          } else if (!this.reskey) {
            this.reskey = KotOR.ResourceTypes[path_obj.ext];
          }

          // Prefer the canonical ext spelling derived from ResourceTypes; if the
          // parsed extension is not registered as an engine resource (e.g. tsv,
          // bat, ps1, json variants outside the table), fall back to the raw
          // extension so dispatchers and tab titles still see it.
          this.ext = KotOR.ResourceTypes.getKeyByValue(this.reskey)
            || (path_obj.ext ? path_obj.ext.toLowerCase() : this.ext);
        break;
        default:
          console.warn('Unhandled Protocol', this.protocol, filepath);
        break;
      }
    }
  }

  getPath(){
    //Check to see if the EditorFile has the path variable set.
    //If not it's because the file was created in memory and hasn't been saved to the HDD yet
    if(this.path && !this.archive_path){
      return this.path;
    }else if(this.archive_path){
      return this.archive_path + '?' + this.resref + '.' + this.ext;
    }
    return undefined;
  }

  /** Normalize a path segment inside `game.dir` / `project.dir` / archive-relative parts. */
  static normalizeReferenceSegment(seg: string): string {
    return String(seg ?? '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  }

  static referenceURIForProjectRelative(rel: string): string {
    const r = EditorFile.normalizeReferenceSegment(rel);
    return `${EditorFileProtocol.FILE}//project.dir/${r}`;
  }

  static referenceURIForGameRelative(rel: string): string {
    const r = EditorFile.normalizeReferenceSegment(rel);
    return `${EditorFileProtocol.FILE}//game.dir/${r}`;
  }

  static referenceURIForSystemVirtualName(fileName: string): string {
    const r = EditorFile.normalizeReferenceSegment(fileName);
    return `${EditorFileProtocol.FILE}//system.dir/${r}`;
  }

  static referenceURIForArchiveResource(
    scheme: 'bif' | 'rim' | 'erf',
    archiveRel: string,
    resref: string,
    restype: string,
  ): string {
    const arch = EditorFile.normalizeReferenceSegment(archiveRel);
    return `${scheme}://game.dir/${arch}?resref=${resref}&restype=${restype}`;
  }

  /** Map protocol enum/string to persisted archive scheme (`mod`/`.sav` archives use `erf`). */
  private static persistedArchiveSchemeFromProtocol(protocolLike: EditorFileProtocol | string | undefined): 'bif' | 'rim' | 'erf' {
    const raw = String(protocolLike ?? '').replace(/:/g, '').toLowerCase();
    if(raw === 'bif'){
      return 'bif';
    }
    if(raw === 'rim'){
      return 'rim';
    }
    return 'erf';
  }

  /** `file:///C:/foo` style for Electron absolute paths; bare Unix absolute → `file://`. */
  static diskPathToFileURI(diskPath: string): string | undefined {
    const n = String(diskPath ?? '').trim().replace(/\\/g, '/');
    if(!n.length){
      return undefined;
    }
    if(/^[a-zA-Z]:/.test(n)){
      return `file:///${n}`;
    }
    if(n.startsWith('/')){
      return `file://${n}`;
    }
    return undefined;
  }

  /**
   * Canonical self-describing reference for Forge lists and `.forge/settings.json`.
   * **Not** the same string as {@link getPath}.
   */
  toReferenceURI(): string | undefined {
    if(this.archive_path && this.resref != null && this.ext != null){
      const scheme = EditorFile.persistedArchiveSchemeFromProtocol(this.protocol);
      const arch = EditorFile.normalizeReferenceSegment(String(this.archive_path));
      return `${scheme}://game.dir/${arch}?resref=${String(this.resref)}&restype=${String(this.ext)}`;
    }

    if(typeof this.path !== 'string' || !this.path.length){
      return undefined;
    }

    if(this.protocol === EditorFileProtocol.FILE || !this.archive_path){
      const rel = EditorFile.normalizeReferenceSegment(this.path);
      if(this.useProjectFileSystem){
        return `${EditorFileProtocol.FILE}//project.dir/${rel}`;
      }
      if(this.useGameFileSystem){
        return `${EditorFileProtocol.FILE}//game.dir/${rel}`;
      }
      if(this.useSystemFileSystem){
        return `${EditorFileProtocol.FILE}//system.dir/${rel}`;
      }
      const disk = EditorFile.diskPathToFileURI(this.path);
      if(disk){
        return disk;
      }
    }

    return undefined;
  }

  static fromReference(uri: string, options: EditorFileOptions = {}): EditorFile {
    return new EditorFile({ ...options, path: uri.trim() });
  }

  /**
   * Rebuild state from persisted JSON/tab blobs: prefer composing a reference URI then `setPath`.
   */
  static referenceStringFromPlain(plain: Partial<EditorFile> & EditorFileOptions): string | undefined {
    const p = plain.path;
    if(typeof p === 'string' && /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(p.trim())){
      return p.trim();
    }

    const ap = plain.archive_path;
    if(ap != null && plain.resref != null && plain.ext != null){
      const scheme = EditorFile.persistedArchiveSchemeFromProtocol((plain as EditorFile).protocol ?? EditorFileProtocol.ERF);
      return EditorFile.referenceURIForArchiveResource(
        scheme,
        String(ap),
        String(plain.resref),
        String(plain.ext),
      );
    }

    if(typeof p === 'string' && p.length){
      const rel = EditorFile.normalizeReferenceSegment(p);
      if(plain.useProjectFileSystem){
        return EditorFile.referenceURIForProjectRelative(rel);
      }
      if(plain.useGameFileSystem){
        return EditorFile.referenceURIForGameRelative(rel);
      }
      if(plain.useSystemFileSystem){
        return EditorFile.referenceURIForSystemVirtualName(rel);
      }
      const disk = EditorFile.diskPathToFileURI(p);
      if(disk){
        return disk;
      }
    }

    return undefined;
  }

  private static overlayHydratedTransientState(target: EditorFile, src: Partial<EditorFile>): void {
    if(src.buffer instanceof Uint8Array){
      target.buffer = src.buffer;
    }
    if(src.buffer2 instanceof Uint8Array){
      target.buffer2 = src.buffer2;
    }
    if(src.handle){
      target.handle = src.handle;
    }
    if(src.handle2){
      target.handle2 = src.handle2;
    }
    if(src.gffObject){
      target.gffObject = src.gffObject;
    }
    if(typeof src.isBlueprint === 'boolean'){
      target.isBlueprint = src.isBlueprint;
    }
    if(typeof src.path2 === 'string' && src.path2.length){
      target.path2 = src.path2.replace(/\\/g, '/');
    }
    if(src.mdlAsciiOnly){
      target.mdlAsciiOnly = true;
    }
  }

  /** Where the MDX is when no path of its own was given, which is also where writing puts it. */
  private placeMdxBesideMdl(): void {
    if(!this.path2 && typeof this.path === 'string' && this.path.length){
      this.path2 = this.path.replace(/\.[^./]+$/, '') + '.mdx';
    }
  }

  static revive(plain: Partial<EditorFile> | EditorFileOptions | Record<string, unknown>): EditorFile {
    const p = plain as Partial<EditorFile> & EditorFileOptions;
    const ref = EditorFile.referenceStringFromPlain(p);
    if(ref){
      const f = EditorFile.fromReference(ref, {
        handle: p.handle,
        handle2: p.handle2,
        trackRecent: p.trackRecent,
      });
      EditorFile.overlayHydratedTransientState(f, p);
      f.#onDisk = (p as StoredEditorFile).onDisk;
      f.#onDisk2 = (p as StoredEditorFile).onDisk2;
      if((p as StoredEditorFile).unsaved && f.buffer.length){
        f.unsaved_changes = true;
      }
      return f;
    }
    return EditorFile.From(p as EditorFile);
  }

  /** Leave a remembered file as it was last saved. False when it was never saved anywhere it can be read from. */
  static dropStoredEdits(stored: StoredEditorFile): boolean {
    if(!stored) return true;
    if(!EditorFile.revive({ ...stored, trackRecent: false }).canReread()) return false;
    delete stored.buffer;
    delete stored.buffer2;
    delete stored.unsaved;
    return true;
  }

  /** Allowed reference schemes for persisted `open_files` (strict). */
  static isValidForgePersistedReference(uri: string): boolean {
    const t = typeof uri === 'string' ? uri.trim() : '';
    if(!t.length || !/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(t)){
      return false;
    }
    const scheme = t.split(':')[0].toLowerCase();
    return scheme === 'file' || scheme === 'bif' || scheme === 'rim' || scheme === 'erf' || scheme === 'mod';
  }

  async readFile(): Promise<EditorFileReadResponse> {
    const held = this.buffer;
    const held2 = this.buffer2;
    const response = await this.readFromSource();
    if(this.buffer !== held){
      this.#syncedBuffer = this.buffer;
      this.#onDisk = this.buffer && fingerprint(this.buffer);
    }
    if(this.buffer2 !== held2){
      this.#onDisk2 = this.buffer2 && fingerprint(this.buffer2);
    }
    return response;
  }

  /**
   * Whether the file is no longer what Forge last read or wrote: another
   * program, or another tab, has changed it. Saving would lose that. False
   * when there is no telling, as for a file that is gone.
   */
  async changedOnDisk(): Promise<boolean> {
    if(!this.hasPlace()) return false;
    const differs = async (path: string, handle: FileSystemFileHandle | undefined, was?: string) => {
      if(was === undefined) return false;
      const now = await this.readPlace(path, handle).catch((): undefined => undefined);
      return !!now && fingerprint(now) !== was;
    };
    return await differs(this.path, this.handle, this.#onDisk)
      || await differs(this.path2, this.handle2, this.#onDisk2);
  }

  /** The bytes where {@link writeTo} would write, now. */
  private async readPlace(path: string, handle: FileSystemFileHandle | undefined): Promise<Uint8Array | undefined> {
    if(this.useProjectFileSystem) return path ? await ProjectFileSystem.readFile(path) : undefined;
    if(this.useGameFileSystem) return path ? await KotOR.GameFileSystem.readFile(path) : undefined;
    if(KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.ELECTRON){
      return path ? new Uint8Array(await fs.promises.readFile(path)) : undefined;
    }
    // Not asked for here: saving asks to write, which covers reading.
    if(!handle || (await handle.queryPermission({ mode: 'read' })) !== 'granted') return undefined;
    return new Uint8Array(await (await handle.getFile()).arrayBuffer());
  }

  private async readFromSource(): Promise<EditorFileReadResponse> {
    return new Promise<EditorFileReadResponse>( async (resolve, reject) => {
      try {
      if (this.reskey == KotOR.ResourceTypes.mdl || this.reskey == KotOR.ResourceTypes.mdx) {
        if (this.mdlAsciiOnly) {
          resolve(await this.readMdlAsciiOnlyFile());
        } else {
          resolve(await this.readMdlMdxFile());
        }
      } else {
        //Common Loader
        if(this.buffer instanceof Uint8Array && this.buffer.length){
          resolve({
            buffer: this.buffer,
          });
        }else{
          if(this.archive_path){
            const archive_path = pathParse(this.archive_path);
            console.log(archive_path.ext)

            switch(this.protocol){
              case EditorFileProtocol.BIF: {
                let bif = KotOR.BIFManager.FindByPath(this.archive_path);
                if(!bif){
                  bif = new KotOR.BIFObject(this.archive_path);
                  await bif.load();
                }
                this.buffer = await bif.getResourceBuffer(bif.getResource(this.resref, this.reskey));
                resolve({
                  buffer: this.buffer,
                });
              }
              break;
              case EditorFileProtocol.ERF:
              case EditorFileProtocol.MOD: {
                let erf = KotOR.ERFManager.FindByPath(this.archive_path);
                if(!erf){
                  erf = new KotOR.ERFObject(this.archive_path);
                  await erf.load();
                }
                this.buffer = await erf.getResourceBufferByResRef(this.resref, this.reskey);
                resolve({
                  buffer: this.buffer,
                });
              }
              break;
              case EditorFileProtocol.RIM: {
                let rim = KotOR.RIMManager.FindByPath(this.archive_path);
                if(!rim){
                  rim = new KotOR.RIMObject(this.archive_path);
                  await rim.load();
                }
                this.buffer = await rim.getResourceBuffer(rim.getResourceInfo(this.resref, this.reskey));
                resolve({
                  buffer: this.buffer,
                });
              }
              break;
              default:
                reject(new Error(`Cannot read from ${this.protocol}`));
              break;
            }
          }else{
            if(typeof this.path === 'string'){
              switch(this.protocol){
                case EditorFileProtocol.FILE:
                  if(this.useGameFileSystem){
                      KotOR.GameFileSystem.readFile(this.path).then( (buffer: Uint8Array) => {
                      this.buffer = buffer;
        
                      resolve({
                        buffer: this.buffer,
                      });
                    }).catch( (err: any) => {
                      reject(err);
                    });
                  }else if(this.useProjectFileSystem){
                    ProjectFileSystem.readFile(this.path).then( (buffer: Uint8Array) => {
                      this.buffer = buffer;
        
                      resolve({
                        buffer: this.buffer,
                      });
                    }).catch( (err: any) => {
                      reject(err);
                    });
                  }else{
                    if(KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.ELECTRON){
                      fs.readFile(this.path, (err, buffer) => {
                        if(err){
                          reject(err);
                          return;
                        }
      
                        this.buffer = new Uint8Array(buffer);
                        resolve({
                          buffer: this.buffer,
                        });
                      });
                    }else{
                      if(this.handle){
                        let granted = (await this.handle.queryPermission({mode: 'read'})) === 'granted';
                        if(!granted){
                          granted = (await this.handle.requestPermission({mode: 'read'})) === 'granted';
                        }
                        
                        if(granted){
                          let file = await this.handle.getFile();
                          this.buffer = new Uint8Array( await file.arrayBuffer() );
                          resolve({
                            buffer: this.buffer,
                          });
                        }else{
                          // Not an empty file: opening it as one would let a save wipe it.
                          reject(new Error(`Permission to read ${this.getFilename()} was not given.`));
                        }
                      }else{
                        reject(new Error(`${this.getFilename()} can no longer be found. Open it again from disk.`));
                      }
                    }
                  }
                break;
                default:
                  reject(new Error(`Cannot read from ${this.protocol}`));
                break;
              }
            }else{
              console.warn('EditorFile.readFile', 'unable to open file', this.protocol);
              this.buffer = new Uint8Array(0);
              resolve({
                buffer: this.buffer,
              });
            }
          }
  
        }
      }
      } catch (err) {
        reject(err);
      }
    });
  }

  /**
   * Load a single on-disk file (`*.mdl.ascii`) with no MDX; used by the model viewer for ASCII exports.
   */
  async readMdlAsciiOnlyFile(): Promise<EditorFileReadResponse> {
    return new Promise<EditorFileReadResponse>(async (resolve, reject) => {
      if (this.buffer instanceof Uint8Array && this.buffer.length) {
        resolve({ buffer: this.buffer });
        return;
      }
      if (!this.path) {
        resolve({ buffer: new Uint8Array(0) });
        return;
      }
      if (this.protocol !== EditorFileProtocol.FILE) {
        resolve({ buffer: new Uint8Array(0) });
        return;
      }
      try {
        if (this.useGameFileSystem) {
          this.buffer = await KotOR.GameFileSystem.readFile(this.path);
        } else if (this.useProjectFileSystem) {
          this.buffer = await ProjectFileSystem.readFile(this.path);
        } else if (KotOR.ApplicationProfile.ENV === KotOR.ApplicationEnvironment.ELECTRON) {
          await new Promise<void>((res, rej) => {
            fs.readFile(this.path, (err, buf) => {
              if (err) {
                rej(err);
                return;
              }
              this.buffer = new Uint8Array(buf);
              res();
            });
          });
        } else if (this.handle) {
          let granted = (await this.handle.queryPermission({ mode: "read" })) === "granted";
          if (!granted) {
            granted = (await this.handle.requestPermission({ mode: "read" })) === "granted";
          }
          if (!granted) {
            reject(new Error(`Permission to read ${this.getFilename()} was not given.`));
            return;
          }
          const file = await this.handle.getFile();
          this.buffer = new Uint8Array(await file.arrayBuffer());
        } else {
          reject(new Error(`${this.getFilename()} can no longer be found. Open it again from disk.`));
          return;
        }
      } catch (e) {
        reject(e);
        return;
      }
      resolve({ buffer: this.buffer ?? new Uint8Array(0) });
    });
  }

  async readMdlMdxFile(): Promise<EditorFileReadResponse> {
    return new Promise<EditorFileReadResponse>( async (resolve, reject) => {
      try{
      if(this.archive_path){
        switch(this.protocol){
          case EditorFileProtocol.BIF:
            try{
              const key_mdl = KotOR.KEYManager.Key.getFileKey(this.resref, KotOR.ResourceTypes['mdl']);
              const key_mdx = KotOR.KEYManager.Key.getFileKey(this.resref, KotOR.ResourceTypes['mdx']);

              if((!(this.buffer instanceof Uint8Array) || !this.buffer?.length) && key_mdl){
                this.buffer = await KotOR.KEYManager.Key.getFileBuffer(key_mdl);
              }

              if((!(this.buffer2 instanceof Uint8Array) || !this.buffer2?.length) && key_mdx){
                this.buffer2 = await KotOR.KEYManager.Key.getFileBuffer(key_mdx);
              }
            }catch(e){
              console.warn('EditorFile.readMdlMdxFile BIF read failed', e);
            }
            
            resolve({
              buffer: this.buffer instanceof Uint8Array ? this.buffer : new Uint8Array(0),
              buffer2: this.buffer2 instanceof Uint8Array ? this.buffer2 : new Uint8Array(0),
            });
          break;
          case EditorFileProtocol.ERF:
          case EditorFileProtocol.MOD: {
            let erf = KotOR.ERFManager.FindByPath(this.archive_path);
            if(!erf){
              erf = new KotOR.ERFObject(this.archive_path);
              await erf.load();
            }
            if(!(this.buffer instanceof Uint8Array) || !this.buffer?.length){
              this.buffer = await erf.getResourceBufferByResRef(this.resref, KotOR.ResourceTypes['mdl']);
            }
            if(!(this.buffer2 instanceof Uint8Array) || !this.buffer2?.length){
              this.buffer2 = await erf.getResourceBufferByResRef(this.resref, KotOR.ResourceTypes['mdx']);
            }
            resolve({
              buffer: this.buffer,
              buffer2: this.buffer2
            });
          }
          break;
          case EditorFileProtocol.RIM: {
            let rim = KotOR.RIMManager.FindByPath(this.archive_path);
            if(!rim){
              rim = new KotOR.RIMObject(this.archive_path);
              await rim.load();
            }
            if(!(this.buffer instanceof Uint8Array) || !this.buffer?.length){
              this.buffer = await rim.getResourceBufferByResRef(this.resref, KotOR.ResourceTypes['mdl']);
            }
            if(!(this.buffer2 instanceof Uint8Array) || !this.buffer2?.length){
              this.buffer2 = await rim.getResourceBufferByResRef(this.resref, KotOR.ResourceTypes['mdx']);
            }
            resolve({
              buffer: this.buffer,
              buffer2: this.buffer2
            });
          }
          break;
          default:
            reject(new Error(`Cannot read from ${this.protocol}`));
          break;
        }
      }else{
        switch(this.protocol){
          case EditorFileProtocol.FILE:
            if(this.useGameFileSystem){
              //MDL
              if(!(this.buffer instanceof Uint8Array) || !this.buffer?.length) this.buffer = await KotOR.GameFileSystem.readFile(this.path);

              try{
                //MDX
                if(!(this.buffer2 instanceof Uint8Array) || !this.buffer2?.length) this.buffer2 = await KotOR.GameFileSystem.readFile(this.path2);
              }catch(e){
                console.error(e);
              }
  
              resolve({
                buffer: this.buffer,
                buffer2: this.buffer2
              });
            }else if(this.useProjectFileSystem){
              //MDL
              if(!(this.buffer instanceof Uint8Array) || !this.buffer?.length) this.buffer = await ProjectFileSystem.readFile(this.path);

              try{
                //MDX
                this.placeMdxBesideMdl();
                if(!(this.buffer2 instanceof Uint8Array) || !this.buffer2?.length) this.buffer2 = await ProjectFileSystem.readFile(this.path2);
              }catch(e){
                console.error(e);
              }
  
              resolve({
                buffer: this.buffer,
                buffer2: this.buffer2,
              });
            }else{
              if(KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.ELECTRON){
                fs.readFile(this.path, (err, buffer) => {
                  if(err){
                    reject(err);
                    return;
                  }

                  this.buffer = new Uint8Array(buffer);
                  this.placeMdxBesideMdl();
                  fs.readFile(this.path2, (err, buffer2) => {
                    // A model can come without its MDX. One that is there but unreadable must not be saved over.
                    if(err && !isMissingPathError(err)){
                      reject(err);
                      return;
                    }

                    if(buffer2) this.buffer2 = new Uint8Array(buffer2);
                    resolve({
                      buffer: this.buffer,
                      buffer2: this.buffer2,
                    });
                  });
                });
              }else{
                //MDL
                let granted = false;
                if(this.handle){
                  granted = (await this.handle.queryPermission({mode: 'readwrite'})) === 'granted';
                  if(!granted){
                    granted = (await this.handle.requestPermission({mode: 'readwrite'})) === 'granted';
                  }

                  if(!granted){
                    // Not an empty file: opening it as one would let a save wipe it.
                    reject(new Error(`Permission to read the MDL of ${this.resref} was not given.`));
                    return;
                  }

                  let file = await this.handle.getFile();
                  if(file){
                    this.buffer = new Uint8Array( await file.arrayBuffer() );
                  }
                }else if(!this.buffer?.length){
                  reject(new Error(`${this.getFilename()} can no longer be found. Open it again from disk.`));
                  return;
                }

                //MDX
                let granted2 = false;
                if(this.handle2){
                  granted2 = (await this.handle2.queryPermission({mode: 'read'})) === 'granted';
                  if(!granted2){
                    granted2 = (await this.handle2.requestPermission({mode: 'read'})) === 'granted';
                  }

                  if(!granted2){
                    // Not an empty file: opening it as one would let a save wipe it.
                    reject(new Error(`Permission to read the MDX of ${this.resref} was not given.`));
                    return;
                  }
                  
                  let file2 = await this.handle2.getFile();
                  if(file2){
                    this.buffer2 = new Uint8Array( await file2.arrayBuffer() );
                  }
                }

                resolve({
                  buffer: this.buffer,
                  buffer2: this.buffer2,
                });
              }
            }
          break;
          default:
            // Opened from bytes, such as out of an archive, or new.
            resolve({
              buffer: this.buffer instanceof Uint8Array ? this.buffer : new Uint8Array(0),
              buffer2: this.buffer2 instanceof Uint8Array ? this.buffer2 : new Uint8Array(0),
            });
          break;
        }
      }
      }catch(err){
        reject(err);
      }
    });
  }

  getData(){
    return this.buffer;
  }

  getLocalPath(){
    if(!this.archive_path && this.path)
      return this.path;
    else
      return null;
  }

  getFilename(){
    if (this.mdlAsciiOnly) {
      return `${this.resref}.mdl.ascii`;
    }
    return this.resref + "." + this.ext;
  }

  getPrettyPath(){
    if(!this.path && this.archive_path){
      if(this.useGameFileSystem || this.useProjectFileSystem){
        return `${this.protocol}//~/${this.archive_path}`;
      }
      return `${this.archive_path}`;
    }
    if(!this.path){
      return '';
    }

    const parsed = pathParse(this.path);
    if(this.useGameFileSystem){
      if(this.archive_path){
        return `${this.protocol}//~/${this.archive_path}`;
      }
      
      return parsed.dir;
    }else if (this.useProjectFileSystem){
      if(this.archive_path){
        return `${this.protocol}//~/${this.archive_path}`;
      }
      
      return parsed.dir;
    }

    if(this.archive_path){
      return `${this.archive_path}`;
    }
      
    return parsed.dir;
  }

  /**
   * Write bytes using the same backend matrix as {@link readFile}
   * (`game.dir` / `project.dir` / Electron disk / browser file handle).
   * Archives and untitled files return false so the caller can Save As.
   */
  async writeBuffer(data: Uint8Array): Promise<boolean> {
    const edits = this.#edits;
    const ok = await this.writeTo(this.path, this.handle, data);
    if(ok){
      // An editor may have put newer edits in `buffer` meanwhile.
      if(edits === this.#edits) this.buffer = data;
      this.#syncedBuffer = data;
      this.#onDisk = fingerprint(data);
      this.markSaved(edits);
      EditorFile.notifyWritten(this);
    }
    return ok;
  }

  private static writtenListeners = new Set<(file: EditorFile) => void>();

  /** Hear about each file saved (a blueprint, say, so objects using it can update). Returns the way to stop. */
  static onWritten(listener: (file: EditorFile) => void): () => void {
    EditorFile.writtenListeners.add(listener);
    return () => { EditorFile.writtenListeners.delete(listener); };
  }

  private static notifyWritten(file: EditorFile): void {
    for(const listener of [...EditorFile.writtenListeners]){
      try{
        listener(file);
      }catch(e){
        console.warn('A file-saved listener failed', e);
      }
    }
  }

  /**
   * Write the second file of a pair (a model's MDX) as {@link writeBuffer}
   * writes the first. Without a path of its own it goes beside the first
   * file, under `ext`.
   */
  async writeBuffer2(data: Uint8Array, ext: string = 'mdx'): Promise<boolean> {
    if(!this.path2 && typeof this.path === 'string' && this.path.length){
      this.path2 = this.path.replace(/\.[^./]+$/, '') + '.' + ext;
    }
    const ok = await this.writeTo(this.path2, this.handle2, data);
    if(ok){
      this.buffer2 = data;
      this.#onDisk2 = fingerprint(data);
    }
    return ok;
  }

  private async writeTo(path: string, handle: FileSystemFileHandle | undefined, data: Uint8Array): Promise<boolean> {
    if(!(data instanceof Uint8Array)){
      return false;
    }
    if(this.archive_path || this.archive_path2){
      return false;
    }
    try{
      if(this.useProjectFileSystem){
        if(!path || !ProjectFileSystem.hasRoot()){
          return false;
        }
        return await ProjectFileSystem.writeFile(path, data);
      }
      if(this.useGameFileSystem){
        if(!path){
          return false;
        }
        return await KotOR.GameFileSystem.writeFile(path, data);
      }
      if(KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.ELECTRON){
        if(!path){
          return false;
        }
        await writeFileSafely(path, data);
        return true;
      }
      if(handle){
        let granted = (await handle.queryPermission({mode: 'readwrite'})) === 'granted';
        if(!granted){
          granted = (await handle.requestPermission({mode: 'readwrite'})) === 'granted';
        }
        if(!granted){
          return false;
        }
        const stream = await handle.createWritable();
        await stream.write(data as any);
        await stream.close();
        return true;
      }
      return false;
    }catch(e){
      console.error('EditorFile.writeTo', path, e);
      return false;
    }
  }

  async save(): Promise<boolean> {
    return this.writeBuffer(this.buffer);
  }

  saveAs(){
    //stub
  }

  static From(editorFile: EditorFile){
    return new EditorFile(editorFile as EditorFileOptions);
  }

}
