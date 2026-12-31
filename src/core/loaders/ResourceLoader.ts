import * as path from "path";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { toResRef } from "@core/resource/resourceNames";
import { ERFObject } from "@core/resource/ERFObject";
import { RIMObject } from "@core/resource/RIMObject";
import { CacheScope } from "@core/enums/resource/CacheScope";
import { IResourceCacheScopes } from "@core/interface/resource/IResourceCacheScopes";
import { KEYManager } from "@core/managers/KEYManager";
import { RIMManager } from "@core/managers/RIMManager";
import { IRIMResource } from "@core/interface/resource/IRIMResource";
import { IERFResource } from "@core/interface/resource/IERFResource";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import { BIFManager } from "@core/managers/BIFManager";
import { KEYObject } from "@core/resource/KEYObject";
import { IKEYEntry } from "@core/interface/resource/IKEYEntry";
import { IBIFResource } from "@core/interface/resource/IBIFResource";

/** Duck-type archives so cross-bundle ERF/RIM instances (Forge externals) still cache. */
function isRIMArchive(archive: any): archive is RIMObject {
  return !!archive
    && Array.isArray(archive.resources)
    && typeof archive.getResourceBuffer === 'function'
    && typeof archive.hasResource === 'function'
    && !Array.isArray(archive.keyList);
}

function isERFArchive(archive: any): archive is ERFObject {
  return !!archive
    && Array.isArray(archive.keyList)
    && typeof archive.getResourceBufferByResRef === 'function'
    && typeof archive.hasResource === 'function';
}

/**
 * ResourceLoader class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file ResourceLoader.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
/** No archive, key table or module holds the requested resource. */
export class ResourceNotFoundError extends Error {
  constructor(readonly resId: number, readonly resRef: string){
    super(`Resource not found: ResRef: ${resRef} ResId: ${resId}`);
    this.name = 'ResourceNotFoundError';
  }
}

export function isResourceNotFoundError(e: unknown): e is ResourceNotFoundError {
  return e instanceof ResourceNotFoundError;
}

/** Where a file was found. Of a picture's two formats, the one from the lower number is used. */
export enum ResourceSource {
  PROJECT = -1,
  OVERRIDE = 0,
  RIM = 1,
  ERF = 2,
  KEY = 3,
  NONE = 4,
}

/** Files of a project being worked on, which come before all of the game's. */
export interface ProjectFiles {
  /** Take note of files that came, went or changed. */
  refresh(): Promise<void>;
  /** As of the last refresh. */
  has(resId: number, resRef: string): boolean;
  read(resId: number, resRef: string): Promise<Uint8Array | undefined>;
}

export class ResourceLoader {

  /** Set by the editor only; the game has none. */
  static ProjectFiles: ProjectFiles | undefined;

  static Resources: any = {};
  static cache: any = {};
  static CacheScopes: IResourceCacheScopes = {
    override: new Map(),
    global:   new Map(),
    module:   new Map(),
    project:  new Map(),
  };
  static ModuleArchives: (RIMObject | ERFObject)[] = [];

  /** One module archive whose files of some types don't count yet. */
  static HeldBack: { archive: RIMObject | ERFObject, types: ReadonlySet<number> } | undefined;
  /** What each module archive holds, kept only while something is held back. */
  static #moduleEntries: { archive: RIMObject | ERFObject, entries: [number, string, Uint8Array][] }[] = [];

  /** Resource types read synchronously at runtime (loadCachedResource), so kept in memory. */
  static readonly TemplateTypes: number[] = [
    ResourceTypes['ncs'], ResourceTypes['utc'], ResourceTypes['uti'],
    ResourceTypes['utd'], ResourceTypes['utp'], ResourceTypes['uts'],
    ResourceTypes['ute'], ResourceTypes['utt'], ResourceTypes['utw'],
    ResourceTypes['utm'], ResourceTypes['dlg'], ResourceTypes['ssf'],
  ];

  static readonly PictureTypes: number[] = [ResourceTypes['tpc'], ResourceTypes['dds'], ResourceTypes['4pc'], ResourceTypes['tga']];

  /**
   * Override files known by name but not read yet: resType -> resref -> path.
   * An empty or unreadable one stays here. It still counts as the file, so it
   * hides every other copy and the resource can't be loaded.
   */
  static OverrideFiles: Map<number, Map<string, string>> = new Map();
  static #badOverrideFiles: Set<string> = new Set();

  /** Say once that a file in Override can't be used. */
  static reportBadOverrideFile(file: string, reason?: unknown): void {
    if(ResourceLoader.#badOverrideFiles.has(file)) return;
    ResourceLoader.#badOverrideFiles.add(file);
    console.warn(
      `${file} ${reason ? "can't be read" : 'is empty'}. It hides the game's own copy, so nothing loads in its place. `
      + 'Remove it from Override to get the original back.', ...(reason ? [reason] : []));
  }

  /** In Override, but not read yet or not usable. */
  private static hasUnreadOverrideFile(resId: number, resRef: string): boolean {
    return !!ResourceLoader.OverrideFiles.get(resId)?.has(resRef);
  }

  /** patch.erf and the like, first one first: their files come after Override and before everything else. */
  static PatchArchives: ERFObject[] = [];
  static PatchFiles: Map<number, Map<string, Uint8Array>> = new Map();

  /** Pictures are read from the archives when asked for; the rest is small and kept. */
  static async setPatchArchives(archives: ERFObject[]): Promise<void> {
    ResourceLoader.PatchArchives = archives;
    ResourceLoader.PatchFiles = new Map();
    for(const archive of archives){
      for(const key of archive.keyList){
        if(ResourceLoader.PictureTypes.includes(key.resType)) continue;
        let byRef = ResourceLoader.PatchFiles.get(key.resType);
        if(!byRef){ byRef = new Map(); ResourceLoader.PatchFiles.set(key.resType, byRef); }
        const resRef = toResRef(key.resRef);
        if(byRef.has(resRef)) continue;
        byRef.set(resRef, await archive.getResourceBufferByResRef(key.resRef, key.resType));
      }
    }
  }

  /** A picture from the patch archives. */
  static async readPatchPicture(resId: number, resRef: string): Promise<Uint8Array | undefined> {
    resRef = toResRef(resRef);
    for(const archive of ResourceLoader.PatchArchives){
      const info = archive.getResourceInfo(resRef, resId);
      if(info) return archive.getResourceBuffer(info);
    }
    return undefined;
  }

  /** A file from the Override folder. Pictures are read when asked for; the rest is kept. */
  static async readOverrideFile(resId: number, resRef: string): Promise<Uint8Array | undefined> {
    resRef = toResRef(resRef);
    const cached = ResourceLoader.CacheScopes[CacheScope.OVERRIDE].get(resId)?.get(resRef);
    if(cached) return cached;
    const file = ResourceLoader.OverrideFiles.get(resId)?.get(resRef);
    if(!file) return undefined;
    let data: Uint8Array | undefined;
    try{
      data = await GameFileSystem.readFile(file);
    }catch(e){
      ResourceLoader.reportBadOverrideFile(file, e);
      return undefined;
    }
    if(!data || ResourceLoader.isUnusable(resId, data)){
      ResourceLoader.reportBadOverrideFile(file);
      return undefined;
    }
    if(!ResourceLoader.PictureTypes.includes(resId)){
      ResourceLoader.setCache(CacheScope.OVERRIDE, resId, resRef, data);
      ResourceLoader.OverrideFiles.get(resId)?.delete(resRef);
    }
    return data;
  }

  /** An empty file is no use, but for a model's MDX: one of particles and lights alone has no shapes to put there. */
  static isUnusable(resId: number, data: Uint8Array): boolean {
    return !data.length && resId !== ResourceTypes['mdx'];
  }

  static hasOverrideFile(resId: number, resRef: string): boolean {
    resRef = toResRef(resRef);
    return !!ResourceLoader.CacheScopes[CacheScope.OVERRIDE].get(resId)?.has(resRef)
      || !!ResourceLoader.OverrideFiles.get(resId)?.has(resRef);
  }

  /** Where loadResource would take a file from. */
  static findSource(resId: number, resRef: string): ResourceSource {
    resRef = toResRef(resRef);
    if(ResourceLoader.ProjectFiles?.has(resId, resRef)) return ResourceSource.PROJECT;
    if(ResourceLoader.hasOverrideFile(resId, resRef)) return ResourceSource.OVERRIDE;
    if(ResourceLoader.PatchArchives.some((archive) => archive.hasResource(resRef, resId))) return ResourceSource.ERF;
    const archive = ResourceLoader.ModuleArchives.find((archive) => !ResourceLoader.isHeldBack(archive, resId) && archive.hasResource(resRef, resId));
    if(archive) return isRIMArchive(archive) ? ResourceSource.RIM : ResourceSource.ERF;
    return KEYManager.Key?.getFileKey(resRef, resId) ? ResourceSource.KEY : ResourceSource.NONE;
  }

  static getPatchFile(resId: number, resRef: string): Uint8Array | undefined {
    resRef = toResRef(resRef);
    if(ResourceLoader.OverrideFiles.get(resId)?.has(resRef)) return undefined;
    return ResourceLoader.PatchFiles.get(resId)?.get(resRef);
  }

  /** Note an override file so loadResource reads it on first request. */
  static registerOverrideFile(resId: number, resRef: string, file: string){
    let byRef = ResourceLoader.OverrideFiles.get(resId);
    if(!byRef){ byRef = new Map(); ResourceLoader.OverrideFiles.set(resId, byRef); }
    byRef.set(toResRef(resRef), file);
  }

  static InitCache(){
    const resourceTypes = Object.values(ResourceTypes).filter( t => typeof t === 'number' && t < 0xFFFF ) as number[];
    for(let i = 0; i < resourceTypes.length; i++){
      const restype = resourceTypes[i];
      ResourceLoader.CacheScopes[CacheScope.OVERRIDE].set(restype, new Map());
      ResourceLoader.CacheScopes[CacheScope.GLOBAL].set(restype, new Map());
      ResourceLoader.CacheScopes[CacheScope.MODULE].set(restype, new Map());
      ResourceLoader.CacheScopes[CacheScope.PROJECT].set(restype, new Map());
    }
  }

  static async InitOverrideCache(){
    ResourceLoader.ClearCache(CacheScope.OVERRIDE);

  }

  static async InitGlobalCache(){
    ResourceLoader.ClearCache(CacheScope.GLOBAL);
    const cacheableTemplates = ResourceLoader.TemplateTypes;

    console.log('Caching Types:', cacheableTemplates);

    const scope = ResourceLoader.CacheScopes[CacheScope.GLOBAL];
    // Of two entries alike, the first is the one that counts.
    const seen = new Set<string>();
    const keys = KEYManager.Key.keys.filter( k => {
      if(!cacheableTemplates.includes(k.resType)) return false;
      const id = `${toResRef(k.resRef)}:${k.resType}`;
      if(seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    await ResourceLoader.readKeyBuffers(keys, (key, buffer) => {
      scope.get(key.resType).set(toResRef(key.resRef), buffer);
    });
  }

  /**
   * Read many key table resources at once. Keys are grouped by BIF; when most of a BIF
   * is wanted it is read in one sequential read and sliced, otherwise each resource is
   * read on its own. Each buffer handed to onBuffer is its own copy starting at byte 0.
   */
  static async readKeyBuffers(keys: IKEYEntry[], onBuffer: (key: IKEYEntry, buffer: Uint8Array) => void): Promise<void> {
    const byBif = new Map<number, IKEYEntry[]>();
    for(const key of keys){
      const bifIndex = KEYObject.getBIFIndex(key.resId);
      let list = byBif.get(bifIndex);
      if(!list){ list = []; byBif.set(bifIndex, list); }
      list.push(key);
    }

    await Promise.all([...byBif].map(async ([bifIndex, bifKeys]) => {
      const bif = await BIFManager.getBIF(bifIndex);
      if(!bif) return;

      const entries: { key: IKEYEntry, res: IBIFResource }[] = [];
      let wantedBytes = 0;
      for(const key of bifKeys){
        const res = bif.getResourceById(key.resId);
        if(!res || !res.size) continue;
        entries.push({ key, res });
        wantedBytes += res.size;
      }
      if(!entries.length) return;

      const fileSize = KEYManager.Key.bifs[bifIndex]?.fileSize || 0;
      if(fileSize && wantedBytes * 2 >= fileSize){
        const data = await bif.readAll();
        for(const { key, res } of entries){
          // Copy, don't view: readers assume their buffer starts at byte 0.
          onBuffer(key, data.slice(res.offset, res.offset + res.size));
        }
      }else{
        await Promise.all(entries.map(async ({ key, res }) => {
          onBuffer(key, await bif.getResourceBuffer(res));
        }));
      }
    }));
  }

  /**
   * Cache what the module's archives hold; of two resources alike, the first is kept.
   * @param heldBack files that only count once releaseHeldFiles is called.
   */
  static async InitModuleCache(archives: (RIMObject|ERFObject)[], heldBack?: typeof ResourceLoader.HeldBack){
    ResourceLoader.ClearCache(CacheScope.MODULE);
    this.ModuleArchives = archives;
    this.HeldBack = heldBack;
    this.#moduleEntries = [];
    const loaded = await ResourceLoader.#readArchives(archives);
    ResourceLoader.#fillModuleCache(loaded);
    if(heldBack) this.#moduleEntries = loaded;
  }

  /** Puts these archives before those of the module that is loaded. */
  static async AddModuleArchives(archives: (RIMObject|ERFObject)[]){
    this.ModuleArchives = [...archives, ...this.ModuleArchives];
    const loaded = await ResourceLoader.#readArchives(archives);
    if(this.HeldBack) this.#moduleEntries = [...loaded, ...this.#moduleEntries];
    const scope = ResourceLoader.CacheScopes[CacheScope.MODULE];
    for(const [resType, resRef, buffer] of loaded.flatMap(({ entries }) => entries).reverse()){
      scope.get(resType)?.set(resRef, buffer);
    }
  }

  static async #readArchives(archives: (RIMObject|ERFObject)[]): Promise<{ archive: RIMObject | ERFObject, entries: [number, string, Uint8Array][] }[]> {
    let start = Date.now();
    console.log(`InitModuleCache: Start`);

    const loaded = await Promise.all(archives.map(async (archive) => {
      const entries: [number, string, Uint8Array][] = [];
      if(isRIMArchive(archive) || archive instanceof RIMObject){
        for(const resource of archive.resources){
          const buffer = await archive.getResourceBuffer(resource);
          // console.log('InitModuleCache: RIM', resource.resRef.toLocaleLowerCase, buffer);
          entries.push([resource.resType, toResRef(resource.resRef), buffer]);
        }
      }else if(isERFArchive(archive) || (archive as unknown) instanceof ERFObject){
        for(const key of archive.keyList){
          const buffer = await archive.getResourceBufferByResRef(key.resRef, key.resType);
          // console.log('InitModuleCache: ERF', resource.resRef.toLocaleLowerCase, buffer);
          entries.push([key.resType, toResRef(key.resRef), buffer]);
        }
      }else{
        console.warn('InitModuleCache: unrecognized archive type', archive);
      }
      return { archive, entries };
    }));

    let end = Date.now();
    console.log(`InitModuleCache: End - ${((end-start)/1000)}s`);
    return loaded;
  }

  static #fillModuleCache(loaded: { archive: RIMObject | ERFObject, entries: [number, string, Uint8Array][] }[]): void {
    const scope = ResourceLoader.CacheScopes[CacheScope.MODULE];
    for(const { archive, entries } of loaded){
      for(const [resType, resRef, buffer] of entries){
        if(ResourceLoader.isHeldBack(archive, resType)) continue;
        const byRef = scope.get(resType);
        if(byRef && !byRef.has(resRef)) byRef.set(resRef, buffer);
      }
    }
  }

  static isHeldBack(archive: RIMObject | ERFObject, resId: number): boolean {
    const held = ResourceLoader.HeldBack;
    return !!held && held.archive === archive && held.types.has(resId);
  }

  /** From now on every file of the module's archives counts. */
  static releaseHeldFiles(): void {
    if(!ResourceLoader.HeldBack) return;
    ResourceLoader.HeldBack = undefined;
    const loaded = ResourceLoader.#moduleEntries;
    ResourceLoader.#moduleEntries = [];
    ResourceLoader.ClearCache(CacheScope.MODULE);
    ResourceLoader.#fillModuleCache(loaded);
  }

  static ClearCache(scope: CacheScope){
    if(!!ResourceLoader.CacheScopes[scope])
      ResourceLoader.CacheScopes[scope].forEach( cacheType => {
        cacheType.clear();
      });
  }

  static async loadResource(resId: number, resRef: string): Promise<Uint8Array> {
    const project = ResourceLoader.ProjectFiles;
    if(project && resId && resRef){
      await project.refresh();
      const data = await project.read(resId, toResRef(resRef));
      if(data) return data;
    }
    return ResourceLoader.loadGameResource(resId, resRef);
  }

  /** The game's own file, whatever the project has. */
  static async loadGameResource(resId: number, resRef: string): Promise<Uint8Array> {

    if(!resId){
      throw new Error(`Invalid resId ${resId}`);
    }

    if(!resRef){
      throw new Error(`Invalid resRef ${resRef}`);
    }
    resRef = toResRef(resRef);

    // Override comes before the module's own files, whatever the type.
    let data = await ResourceLoader.readOverrideFile(resId, resRef);
    if(data){
      return data;
    }
    if(ResourceLoader.hasUnreadOverrideFile(resId, resRef)){
      throw new ResourceNotFoundError(resId, resRef);
    }

    if(ResourceLoader.PictureTypes.includes(resId)){
      data = await ResourceLoader.readPatchPicture(resId, resRef);
      if(data){
        return data;
      }
    }

    //Resource Cache
    data = ResourceLoader.getCache(resId, resRef);
    if(data){
      return data;
    }

    // data = await this.searchLocal(resId, resRef);
    // if(data){
    // ResourceLoader.setCache(null, resId, resRef, data);
    // return data;
    // }

    // Sounds are big, and what plays them keeps them.
    const keep = resId !== ResourceTypes['wav'];

    data = await this.searchKeyTable(resId, resRef);
    if(data){
      if(keep) ResourceLoader.setCache(null, resId, resRef, data);
      return data;
    }

    data = await this.searchModuleArchives(resId, resRef);
    if(data){
      if(keep) ResourceLoader.setCache(null, resId, resRef, data);
      return data;
    }

    //Resource Not Found
    if(!data){
      throw new ResourceNotFoundError(resId, resRef);
    }

  }

  static loadCachedResource(resId: number, resRef: string): Uint8Array {
    return ResourceLoader.getCache(resId, resRef);
  }

  static setResource(resId: number, resRef: string, opts = {}){
    resRef = resRef.toLowerCase();

    if(typeof ResourceLoader.Resources[resId] === 'undefined'){
      ResourceLoader.Resources[resId] = {};
    }
    ResourceLoader.Resources[resId][resRef] = opts;
  }

  static getResource(resId: number, resRef: string){
    if(typeof ResourceLoader.Resources[resId] !== 'undefined'){
      if(typeof ResourceLoader.Resources[resId][resRef] !== 'undefined'){
        return ResourceLoader.Resources[resId][resRef];
      }
    }
    return null;
  }

  static clearCache(){
    ResourceLoader.cache = {};
  }

  static getCache(resId: number, resRef: string): Uint8Array {
    resRef = toResRef(resRef);
    if(ResourceLoader.CacheScopes[CacheScope.OVERRIDE].get(resId).has(resRef)){
      return ResourceLoader.CacheScopes[CacheScope.OVERRIDE].get(resId).get(resRef);
    }
    if(ResourceLoader.hasUnreadOverrideFile(resId, resRef)) return null;

    const patched = ResourceLoader.getPatchFile(resId, resRef);
    if(patched) return patched;

    if(ResourceLoader.CacheScopes[CacheScope.MODULE].get(resId).has(resRef)){
      return ResourceLoader.CacheScopes[CacheScope.MODULE].get(resId).get(resRef);
    }

    if(ResourceLoader.CacheScopes[CacheScope.GLOBAL].get(resId).has(resRef)){
      return ResourceLoader.CacheScopes[CacheScope.GLOBAL].get(resId).get(resRef);
    }

    if(typeof ResourceLoader.cache[resId] !== 'undefined'){
      if(typeof ResourceLoader.cache[resId][resRef] !== 'undefined'){
        return ResourceLoader.cache[resId][resRef];
      }
    }
    return null;
  }

  static setCache(type: CacheScope, resId: number, resRef: string, buffer: Uint8Array){
    resRef = toResRef(resRef);
    const cache = ResourceLoader.CacheScopes[type];
    if(cache){
      ResourceLoader.CacheScopes[type].get(resId).set(resRef, buffer);
      return;
    }

    if(typeof ResourceLoader.cache[resId] === 'undefined')
      ResourceLoader.cache[resId] = {};

    ResourceLoader.cache[resId][resRef] = buffer;
  }

  static async searchLocal(resId: number, resRef = ''): Promise<Uint8Array> {
    let data = await this.searchOverride(resId, resRef);
    if(data){
      return data;
    }
  }

  /**
   * Search for a resource in the game Override folder (loose files).
   * Used when the resource was not pre-cached by InitOverrideCache (e.g. added after init)
   * or when loading without a prior full override scan.
   * Path is the one noted by the override scan (TSL also takes files from subfolders),
   * else Override/{resRef}.{ext} where ext is derived from resId via ResourceTypes.
   */
  static async searchOverride(resId: number, resRef = ''): Promise<Uint8Array> {
    if (!resRef) {
      return undefined;
    }
    const ext = Object.keys(ResourceTypes).find(
      (k) => typeof ResourceTypes[k] === "number" && ResourceTypes[k] === resId
    );
    if (!ext) {
      return undefined;
    }
    const kept = ResourceLoader.CacheScopes[CacheScope.OVERRIDE].get(resId)?.get(toResRef(resRef));
    if (kept) {
      return kept;
    }
    const normalizedRef = resRef.toLowerCase();
    const filepath = ResourceLoader.OverrideFiles.get(resId)?.get(toResRef(resRef))
      ?? path.join("Override", `${normalizedRef}.${ext}`);
    try {
      const exists = await GameFileSystem.exists(filepath);
      if (!exists) {
        return undefined;
      }
      const buffer = await GameFileSystem.readFile(filepath);
      if (!buffer || !buffer.length) {
        return undefined;
      }
      return buffer;
    } catch {
      return undefined;
    }
  }

  static async searchModuleArchives(resId: number, resRef = ''): Promise<Uint8Array> {
    const archiveCount = this.ModuleArchives.length;

    for(let i = 0; i < archiveCount; i++){
      const archive = this.ModuleArchives[i];
      if(ResourceLoader.isHeldBack(archive, resId)){ continue; }
      if(isRIMArchive(archive) || archive instanceof RIMObject){
        if(!archive.hasResource(resRef, resId)){ continue; }
        const data = await archive.getResourceBufferByResRef(resRef, resId);
        if(data){
          return data;
        }
      }else if(isERFArchive(archive) || (archive as unknown) instanceof ERFObject){
        if(!archive.hasResource(resRef, resId)){ continue; }
        const data = await archive.getResourceBufferByResRef(resRef, resId);
        if(data){
          return data;
        }
      }
    }

    return undefined;
  }

  static async searchKeyTable(resId: number, resRef: string): Promise<Uint8Array> {
    const keyLookup = KEYManager.Key.getFileKey(resRef, resId);
    if(keyLookup){
      return await KEYManager.Key.getFileBuffer(keyLookup);
    }
  }

  static async searchModules(resId: number, resRef: string): Promise<Uint8Array> {
    const rims = Array.from(RIMManager.RIMs.values());
    const rimCount = rims.length;

    for(let i = 0; i < rimCount; i++){
      const rim = rims[i];
      if(!rim || !rim.hasResource(resRef, resId)){ continue; }

      return await rim.getResourceBufferByResRef(resRef, resId);
    }
  }

}
