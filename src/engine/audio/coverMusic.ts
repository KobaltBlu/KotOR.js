import { AudioLoader } from "@engine/audio/AudioLoader";
import { AudioEngine } from "@engine/audio/AudioEngine";
import type { AmbientAudioEmitter } from "@engine/audio/AmbientAudioEmitter";

/** The first game's dark side ending, shown without its own sound but with this music instead. */
const EVIL_ENDING_MOVIE = '55';
const EVIL_ENDING_MUSIC = 'evil_ending';

/** What each emitter should be playing, so a track that loads late does not start after its time. */
const wanted = new Map<AmbientAudioEmitter, string>();

async function play(emitter: AmbientAudioEmitter, resRef: string, loop: boolean){
  wanted.set(emitter, resRef);
  try{
    const data = await AudioLoader.LoadMusic(resRef);
    if(wanted.get(emitter) !== resRef) return;
    emitter.setData(data.buffer as ArrayBuffer);
    emitter.name = resRef;
    await emitter.play(loop);
    if(wanted.get(emitter) !== resRef) emitter.stop(false);
  }catch(e){
    console.warn('Music not played', resRef, e);
  }
}

function stop(emitter: AmbientAudioEmitter | undefined){
  if(!emitter || !wanted.delete(emitter)) return;
  emitter.stop(false);
}

/** Loop a load screen's music until {@link stopLoadMusic}. */
export function startLoadMusic(resRef: string): void {
  if(!resRef) return;
  void play(AudioEngine.GetAudioEngine().loadMusicAudioEmitter, resRef, true);
}

export function stopLoadMusic(): void {
  stop(AudioEngine.engines[0]?.loadMusicAudioEmitter);
}

export function isEvilEnding(movieName: string): boolean {
  return movieName.toLowerCase() === EVIL_ENDING_MOVIE;
}

/** The dark side ending's music plays on from its movie until the credits close. */
export function startEvilEndingMusic(): void {
  void play(AudioEngine.GetAudioEngine().movieMusicAudioEmitter, EVIL_ENDING_MUSIC, false);
}

export function stopEvilEndingMusic(): void {
  stop(AudioEngine.engines[0]?.movieMusicAudioEmitter);
}

export function isEvilEndingMusicWanted(): boolean {
  const emitter = AudioEngine.engines?.[0]?.movieMusicAudioEmitter;
  return !!emitter && wanted.has(emitter);
}
