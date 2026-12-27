import * as path from "path";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import { ResourceLoader } from "@core/loaders/ResourceLoader";
import { ERFObject } from "@core/resource/ERFObject";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { CacheScope } from "@core/enums/resource/CacheScope";

/** Run fn over items with at most `limit` running at once. */
async function forEachLimited<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while(next < items.length){
      await fn(items[next++]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/**
 * Boot-time loaders for the loose game folders (Override and the stream audio
 * folders), shared by the game and Forge.
 */
export class GameFolderLoader {

  /** Recursive folder listings kept for one later reader (Forge's resource explorer). */
  static #kept: Map<string, Promise<string[]>> = new Map();

  static #key(folder: string): string {
    return folder.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').toLowerCase();
  }

  static #listRecursive(folder: string): Promise<string[]> {
    return GameFileSystem.readdir(folder, { recursive: true });
  }

  /**
   * A recursive listing of a folder. Returns the listing kept by an earlier
   * indexStreamAudio(folder, { keepListing: true }) and forgets it, so the
   * folder is walked once at boot and every later call reads it fresh.
   */
  static takeListing(folder: string): Promise<string[]> {
    const key = GameFolderLoader.#key(folder);
    const kept = GameFolderLoader.#kept.get(key);
    if(kept){
      GameFolderLoader.#kept.delete(key);
      return kept;
    }
    return GameFolderLoader.#listRecursive(folder);
  }

  static clearKeptListings(): void {
    GameFolderLoader.#kept.clear();
  }

  /** Stream audio folders still being indexed. */
  static #indexing: Set<Promise<void>> = new Set();

  static get isIndexingStreamAudio(): boolean {
    return GameFolderLoader.#indexing.size > 0;
  }

  /** Resolves once every stream audio folder that has started indexing is done. */
  static async whenStreamAudioIndexed(): Promise<void> {
    while(GameFolderLoader.#indexing.size){
      await Promise.allSettled([...GameFolderLoader.#indexing]);
    }
  }

  /**
   * Register every file under a stream audio folder (streammusic, streamsounds,
   * streamwaves, streamvoice) so ResourceLoader can find it by resref.
   * @param options.keepListing - keep the listing for one takeListing call.
   */
  static indexStreamAudio(folder: string, options: { keepListing?: boolean } = {}): Promise<void> {
    const indexing = GameFolderLoader.#indexStreamAudio(folder, options);
    GameFolderLoader.#indexing.add(indexing);
    const done = () => { GameFolderLoader.#indexing.delete(indexing); };
    indexing.then(done, done);
    return indexing;
  }

  static async #indexStreamAudio(folder: string, options: { keepListing?: boolean }): Promise<void> {
    const listing = GameFolderLoader.#listRecursive(folder);
    if(options.keepListing){
      const key = GameFolderLoader.#key(folder);
      GameFolderLoader.#kept.set(key, listing);
      // A failed walk is not kept: the next reader tries again.
      listing.catch(() => {
        if(GameFolderLoader.#kept.get(key) === listing) GameFolderLoader.#kept.delete(key);
      });
    }
    const files = await listing;
    for(let i = 0, len = files.length; i < len; i++){
      const f = files[i];
      const parsed = path.parse(f);
      const ext = parsed.ext.substr(1, parsed.ext.length);
      if(typeof ResourceTypes[ext] != 'undefined'){
        ResourceLoader.setResource(ResourceTypes[ext], parsed.name.toLowerCase(), {
          inArchive: false,
          file: f,
          resref: parsed.name,
          resid: ResourceTypes[ext],
          ext: ext,
          offset: 0,
          length: 0
        });
      }
    }
  }

  /** The first game's updates come in patch.erf, whose files replace the ones the game shipped with. */
  static async loadPatch(): Promise<void> {
    if(!(await GameFileSystem.exists('patch.erf'))){
      await ResourceLoader.setPatchArchive(undefined);
      return;
    }
    await ResourceLoader.setPatchArchive(await new ERFObject('patch.erf').load());
  }

  /**
   * Templates, scripts and 2DAs are looked up synchronously, so read those now.
   * Every other Override file is only registered and read the first time it's requested.
   */
  static async loadOverride(): Promise<void> {
    const files = await GameFileSystem.readdir('Override', { recursive: false });
    const validOverrideFiles = files
      .map(f => {
        const parsed = path.parse(f);
        const ext = parsed.ext.substr(1, parsed.ext.length)?.toLocaleLowerCase();
        return { f, parsed, resId: ResourceTypes[ext] };
      })
      .filter(({ resId }) => typeof resId !== 'undefined');

    const readNow = new Set<number>([...ResourceLoader.TemplateTypes, ResourceTypes['2da']]);
    for(const { f, parsed, resId } of validOverrideFiles){
      if(!readNow.has(resId)){
        ResourceLoader.registerOverrideFile(resId, parsed.name, f);
      }
    }
    await forEachLimited(validOverrideFiles.filter(({ resId }) => readNow.has(resId)), 16, async ({ f, parsed, resId }) => {
      const buffer = await GameFileSystem.readFile(f);
      if(!buffer || !buffer.length) return;
      ResourceLoader.setCache(CacheScope.OVERRIDE, resId, parsed.name.toLocaleLowerCase(), buffer);
    });
  }

}
