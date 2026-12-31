import { ResourceLoader } from "@engine/loaders";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { AudioFile } from "@engine/audio/AudioFile";
import * as path from "path";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import { GameFolderLoader } from "@core/loaders/GameFolderLoader";

/**
 * AudioLoader class.
 * 
 * The AudioLoader class is used for finding and loading audio files by name and filetype.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file AudioLoader.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class AudioLoader {

  constructor () { }

  static toArrayBuffer(buffer: Uint8Array) {
    let ab = new ArrayBuffer(buffer.length);
    let view = new Uint8Array(ab);
    for (let i = 0; i < buffer.length; ++i) {
        view[i] = buffer[i];
    }
    return ab;
}

  /**
   * A sound the game keeps in memory. It is looked for like any other file:
   * Override, the module's archives, then the game's own. Never in the stream folders.
   */
  static async LoadSound (resRef: string): Promise<Uint8Array> {
    const buffer = await ResourceLoader.loadResource(ResourceTypes['wav'], resRef);
    // Whoever plays it takes the bytes away, so the loader keeps its own.
    const own = buffer.slice();
    const data = await new AudioFile(own).getPlayableByteStream();
    return data.byteLength ? data : own;
  }

  /**
   * A sound the game streams. Only streamsounds is looked in, so a file in
   * Override or a module can't replace it.
   */
  static async LoadStreamSound (resRef: string): Promise<Uint8Array> {
    const ref = (resRef || '').trim().toLowerCase();
    if(!ref) throw new Error('LoadStreamSound: no name given');
    const buffer = await GameFileSystem.readFile(path.join('streamsounds', `${ref}.wav`));
    if(!buffer?.length) throw new Error(`LoadStreamSound: ${ref}.wav is empty`);
    return new AudioFile(buffer).getPlayableByteStream();
  }

  /** The sting that ends a fight. TSL looks among the music before the sounds. */
  static async LoadStinger (resRef: string, musicFirst: boolean) {
    if(musicFirst){
      try{
        return await AudioLoader.LoadMusic(resRef);
      }catch{
        /* not among the music */
      }
    }
    return AudioLoader.LoadStreamSound(resRef);
  }

  static async LoadStreamWave (resRef: string) {
    // A plain MP3 file counts too, behind a WAV file of the same name.
    const find = () => ResourceLoader.getResource(ResourceTypes['wav'], resRef) ?? ResourceLoader.getResource(ResourceTypes['mp3'], resRef);
    let snd = find();
    if(!snd && GameFolderLoader.isIndexingStreamAudio){
      // The stream folders are indexed in the background; wait rather than miss the line.
      await GameFolderLoader.whenStreamAudioIndexed();
      snd = find();
    }
    if(!!snd){
      try{
        const buffer = await GameFileSystem.readFile(snd.file);
        const af = new AudioFile(buffer);
        const data = await af.getPlayableByteStream();
        return data;
      }catch(e){
        console.log(`AudioLoader.LoadStreamWave : read`);
        console.error(e);
        throw e;
      }
    }else{
      throw new Error(`LoadSteamWave: failed to locate playable resource`);
    }
  }

  static async LoadMusic (resRef?: string){
    return await AudioLoader.LoadAmbientSound(resRef);
  }

  static async LoadAmbientSound (resRef: string): Promise<Uint8Array> {
    const key = String(resRef || '').toLowerCase();
    try{
      let pending = AudioLoader.streamCache.get(key);
      if(pending){
        // Most recently used goes last.
        AudioLoader.streamCache.delete(key);
        AudioLoader.streamCache.set(key, pending);
      }else{
        pending = AudioLoader.decodeStream(resRef);
        AudioLoader.rememberStream(key, pending);
      }
      // Callers hand the buffer to decodeAudioData, which detaches it.
      return (await pending).bytes.slice();
    }catch(e){
      console.log(`AudioLoader.LoadAmbientSound : read`);
      console.error(e);
      throw e;
    }
  }

  /**
   * Decoded (playable) streammusic files, most recently used last. ADPCM decode
   * is the expensive part of loading area music, and the same tracks come back
   * on reloads, area transitions, and day/night rows that share a file.
   */
  static streamCacheBudgetBytes = 64 * 1024 * 1024;
  private static streamCache = new Map<string, Promise<{ bytes: Uint8Array }>>();
  private static streamCacheSizes = new Map<string, number>();
  private static streamCacheBytes = 0;

  static clearStreamCache(): void {
    AudioLoader.streamCache.clear();
    AudioLoader.streamCacheSizes.clear();
    AudioLoader.streamCacheBytes = 0;
  }

  private static async decodeStream(resRef: string): Promise<{ bytes: Uint8Array }> {
    const file = path.join('streammusic', resRef);
    const buffer = await GameFileSystem.readFile(file+'.wav').catch((missing: unknown) =>
      GameFileSystem.readFile(file+'.mp3').catch(() => { throw missing; }));
    const af = new AudioFile(buffer);
    const playable = await af.getPlayableByteStream();
    // Own the bytes exactly (the playable stream may be a view of a larger buffer).
    return { bytes: playable.slice() };
  }

  private static rememberStream(key: string, pending: Promise<{ bytes: Uint8Array }>): void {
    const cache = AudioLoader.streamCache;
    cache.set(key, pending);
    pending.then(({ bytes }) => {
      if(cache.get(key) !== pending){ return; }
      AudioLoader.streamCacheSizes.set(key, bytes.byteLength);
      AudioLoader.streamCacheBytes += bytes.byteLength;
      for(const oldKey of cache.keys()){
        if(AudioLoader.streamCacheBytes <= AudioLoader.streamCacheBudgetBytes || oldKey === key){ break; }
        AudioLoader.evictStream(oldKey);
      }
      if(AudioLoader.streamCacheBytes > AudioLoader.streamCacheBudgetBytes){
        AudioLoader.evictStream(key); // larger than the whole budget
      }
    }, () => {
      if(cache.get(key) === pending){ cache.delete(key); }
    });
  }

  private static evictStream(key: string): void {
    AudioLoader.streamCache.delete(key);
    const size = AudioLoader.streamCacheSizes.get(key);
    if(size !== undefined){
      AudioLoader.streamCacheSizes.delete(key);
      AudioLoader.streamCacheBytes -= size;
    }
  }

}
