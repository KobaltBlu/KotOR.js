import * as path from "path";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { ERFObject } from "@core/resource/ERFObject";
import { RIMObject } from "@core/resource/RIMObject";
import { CacheScope } from "@core/enums/resource/CacheScope";
import { IResourceCacheScopes } from "@core/interface/resource/IResourceCacheScopes";
import { KEYManager } from "@core/managers/KEYManager";
import { RIMManager } from "@core/managers/RIMManager";
import { IRIMResource } from "@core/interface/resource/IRIMResource";
import { IERFResource } from "@core/interface/resource/IERFResource";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";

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

export class ResourceLoader {

  static Resources: any = {};
  static cache: any = {};
  static CacheScopes: IResourceCacheScopes = {
    override: new Map(),
    global:   new Map(),
    module:   new Map(),
    project:  new Map(),
  };
  static ModuleArchives: (RIMObject | ERFObject)[] = [];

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
    const cacheableTemplates = [
      ResourceTypes['ncs'], ResourceTypes['utc'], ResourceTypes['uti'],
      ResourceTypes['utd'], ResourceTypes['utp'], ResourceTypes['uts'],
      ResourceTypes['ute'], ResourceTypes['utt'], ResourceTypes['utw'],
      ResourceTypes['utm'], ResourceTypes['dlg'], ResourceTypes['ssf'],
    ];

    console.log('Caching Types:', cacheableTemplates);

    const scope = ResourceLoader.CacheScopes[CacheScope.GLOBAL];
    const keys = KEYManager.Key.keys.filter( k => cacheableTemplates.includes(k.resType) );
    await Promise.all(keys.map(async (key) => {
      const buffer = await KEYManager.Key.getFileBuffer(key);
      scope.get(key.resType).set(
        key.resRef.toLocaleLowerCase(),
        buffer
      );
    }));
  }

  static async InitModuleCache(archives: (RIMObject|ERFObject)[]){
    ResourceLoader.ClearCache(CacheScope.MODULE);
    this.ModuleArchives = archives;

    let start = Date.now();
    console.log(`InitModuleCache: Start`);

    const scope = ResourceLoader.CacheScopes[CacheScope.MODULE];
    await Promise.all(archives.map(async (archive) => {
      if(isRIMArchive(archive) || archive instanceof RIMObject){
        const resources = archive.resources;
        for(let i = 0; i < resources.length; i++){
          const resource = resources[i];
          const buffer = await archive.getResourceBuffer(resource);
          // console.log('InitModuleCache: RIM', resource.resRef.toLocaleLowerCase, buffer);
          scope.get(resource.resType)?.set(
            resource.resRef.toLocaleLowerCase(),
            buffer
          );
        }
      }else if(isERFArchive(archive) || (archive as unknown) instanceof ERFObject){
        const keyList = archive.keyList;
        for(let i = 0; i < keyList.length; i++){
          const key = keyList[i];
          const buffer = await archive.getResourceBufferByResRef(key.resRef, key.resType);
          // console.log('InitModuleCache: ERF', resource.resRef.toLocaleLowerCase, buffer);
          scope.get(key.resType)?.set(
            key.resRef.toLocaleLowerCase(),
            buffer
          );
        }
      }else{
        console.warn('InitModuleCache: unrecognized archive type', archive);
      }
    }));

    let end = Date.now();
    console.log(`InitModuleCache: End - ${((end-start)/1000)}s`);

  }

  static ClearCache(scope: CacheScope){
    if(!!ResourceLoader.CacheScopes[scope])
      ResourceLoader.CacheScopes[scope].forEach( cacheType => {
        cacheType.clear();
      });
  }

  static async loadResource(resId: number, resRef: string): Promise<Uint8Array> {

    if(!resId){
      throw new Error(`Invalid resId ${resId}`);
    }

    if(!resRef){
      throw new Error(`Invalid resRef ${resRef}`);
    }

    //Resource Cache
    let data = ResourceLoader.getCache(resId, resRef);
    if(data){
      return data;
    }

    // data = await this.searchLocal(resId, resRef);
    // if(data){
    // ResourceLoader.setCache(null, resId, resRef, data);
    // return data;
    // }

    data = await this.searchKeyTable(resId, resRef);
    if(data){
      ResourceLoader.setCache(null, resId, resRef, data);
      return data;
    }

    data = await this.searchModuleArchives(resId, resRef);
    if(data){
      ResourceLoader.setCache(null, resId, resRef, data);
      return data;
    }

    //Resource Not Found
    if(!data){
      throw new ResourceNotFoundError(resId, resRef);
    }

  }

  static loadCachedResource(resId: number, resRef: string): Uint8Array {
    return ResourceLoader.getCache(resId, resRef.toLocaleLowerCase());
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
    if(ResourceLoader.CacheScopes[CacheScope.OVERRIDE].get(resId).has(resRef)){
      return ResourceLoader.CacheScopes[CacheScope.OVERRIDE].get(resId).get(resRef);
    }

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
   * Path is Override/{resRef}.{ext} where ext is derived from resId via ResourceTypes.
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
    const normalizedRef = resRef.toLowerCase();
    const filepath = path.join("Override", `${normalizedRef}.${ext}`);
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
