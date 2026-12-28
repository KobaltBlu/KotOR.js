import type { AmbientAudioEmitter } from "@engine/audio/AmbientAudioEmitter";

/** Changing or stopping an area's music fades it out over this long (ms). */
export const AREA_MUSIC_FADE_MS = 800;
/** The background sound fades out over this long (ms). */
export const AMBIENT_SOUND_FADE_MS = 6000;

/** Battle music starts again this long after it ends (ms). */
const BATTLE_REPEAT_MS = 1000;
/** Wait between the end of the area's music and the start of battle music (ms). */
const BATTLE_START_MS = 10;
/** Music that could not be played is tried again after this long (ms). */
const RETRY_MS = 10000;
/** Silence between two plays of the music until the area sets its own (ms). */
const DEFAULT_MUSIC_DELAY_MS = 30000;

type SoundtrackEmitters = {
  musicDay: AmbientAudioEmitter;
  musicNight: AmbientAudioEmitter;
  battle: AmbientAudioEmitter;
  ambientDay: AmbientAudioEmitter;
  ambientNight: AmbientAudioEmitter;
  playStinger: () => void;
};

const sameTrack = (a: string, b: string): boolean => !!a && a.toLowerCase() === (b || '').toLowerCase();

/**
 * Music and background sound of an area.
 *
 * The day, night and battle tracks share one stream: a track only starts once
 * the last one has faded out. Music plays through once, stays silent for the
 * area's music delay, then plays again. The background sound loops.
 *
 * @file AreaSoundtrack.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class AreaSoundtrack {
  /** The area is on screen. Before that, requests are only remembered. */
  started: boolean = false;
  /** Off while a minigame plays music of its own. */
  musicAllowed: boolean = true;
  musicWanted: boolean = true;
  battleWanted: boolean = false;
  ambientWanted: boolean = true;
  night: boolean = false;
  /** Silence between two plays of the area's music (ms). */
  musicDelayMs: number = DEFAULT_MUSIC_DELAY_MS;

  /** Silence left before music starts again (ms); 0 until it is worked out. */
  private waitMs: number = 0;
  /** What the music stream and the background stream last played. */
  private lastMusic: string = '';
  private lastAmbient: string = '';
  /** The background sound could not be played; it is not tried again until it changes. */
  private ambientFailed: boolean = false;
  /** The newest request for each stream's track. */
  private loading = new Map<AmbientAudioEmitter, object>();

  constructor(private emitters: SoundtrackEmitters){}

  /** Forget the last area. */
  reset(musicDelayMs: number = DEFAULT_MUSIC_DELAY_MS){
    this.started = false;
    this.musicAllowed = true;
    this.musicWanted = true;
    this.battleWanted = false;
    this.ambientWanted = true;
    this.waitMs = 0;
    this.lastMusic = '';
    this.lastAmbient = '';
    this.ambientFailed = false;
    this.night = false;
    this.loading.clear();
    this.musicDelayMs = Math.max(1, musicDelayMs || 0);
  }

  /** The area is ready: start what it wants to hear. */
  start(){
    this.started = true;
    if(this.battleWanted) this.playBattle(true);
    else if(this.musicWanted) this.playMusic(true);
    if(this.ambientWanted) this.playAmbient(true);
  }

  private musicStreams(): AmbientAudioEmitter[] {
    return [this.emitters.musicDay, this.emitters.musicNight, this.emitters.battle];
  }

  private ambientStreams(): AmbientAudioEmitter[] {
    return [this.emitters.ambientDay, this.emitters.ambientNight];
  }

  /** Something is playing or still fading out. */
  isMusicBusy(): boolean {
    return this.musicStreams().some((emitter) => emitter.busy);
  }

  isAmbientBusy(): boolean {
    return this.ambientStreams().some((emitter) => emitter.busy);
  }

  private fadeMusic(){
    for(const emitter of this.musicStreams()){
      if(emitter.busy) void emitter.fadeOutAndStop(AREA_MUSIC_FADE_MS / 1000);
    }
  }

  private startMusic(emitter: AmbientAudioEmitter){
    this.lastMusic = emitter.name || '';
    this.waitMs = 0;
    if(!emitter.data){
      this.waitMs = RETRY_MS;
      return;
    }
    void Promise.resolve(emitter.play(false)).then((playing) => {
      if(!playing && !this.isMusicBusy() && this.waitMs === 0) this.waitMs = RETRY_MS;
    });
  }

  playMusic(play: boolean){
    if(!this.started){
      this.musicWanted = play;
      return;
    }
    if(!play){
      this.fadeMusic();
      this.musicWanted = false;
      return;
    }
    if(!this.musicAllowed) return;
    if(!this.isMusicBusy()) this.startMusic(this.night ? this.emitters.musicNight : this.emitters.musicDay);
    this.musicWanted = true;
  }

  playBattle(play: boolean){
    if(!this.started){
      this.battleWanted = play;
      return;
    }
    const { battle, playStinger } = this.emitters;
    if(!play){
      if(!this.battleWanted) return;
      this.fadeMusic();
      if(this.musicAllowed) playStinger();
      this.playMusic(true);
      this.battleWanted = false;
      return;
    }
    if(!this.musicAllowed || !battle.data) return;
    this.battleWanted = true;
    if(!this.isMusicBusy()){
      this.startMusic(battle);
    }else if(!sameTrack(this.lastMusic, battle.name)){
      this.fadeMusic();
      this.musicWanted = false;
      this.waitMs = BATTLE_START_MS;
    }
  }

  playAmbient(play: boolean){
    this.ambientWanted = play;
    if(!this.started) return;
    if(!play){
      this.ambientFailed = false;
      for(const emitter of this.ambientStreams()){
        if(emitter.busy) void emitter.fadeOutAndStop(AMBIENT_SOUND_FADE_MS / 1000);
      }
      return;
    }
    if(this.isAmbientBusy()) return;
    const emitter = this.night ? this.emitters.ambientNight : this.emitters.ambientDay;
    if(!emitter.data || this.ambientFailed) return;
    this.lastAmbient = emitter.name || '';
    void Promise.resolve(emitter.play(true)).then((playing) => {
      if(!playing && this.ambientWanted && !this.isAmbientBusy()) this.ambientFailed = true;
    });
  }

  /** A script picks another day or night track; it plays even if the music had been stopped. */
  async changeMusic(night: boolean, name: string, load: () => Promise<ArrayBuffer | undefined>){
    const emitter = night ? this.emitters.musicNight : this.emitters.musicDay;
    if(this.started && this.isMusicBusy() && sameTrack(this.lastMusic, emitter.name)) this.playMusic(false);
    if(!await this.replace(emitter, name, load) || !this.started) return;
    this.playMusic(true);
    // Its first repeat comes without the silence.
    this.waitMs = 1;
  }

  async changeBattle(name: string, load: () => Promise<ArrayBuffer | undefined>){
    const { battle } = this.emitters;
    const restart = this.started && this.isMusicBusy() && sameTrack(this.lastMusic, battle.name);
    if(restart) this.playBattle(false);
    if(await this.replace(battle, name, load) && restart) this.playBattle(true);
  }

  async changeAmbient(night: boolean, name: string, load: () => Promise<ArrayBuffer | undefined>){
    const emitter = night ? this.emitters.ambientNight : this.emitters.ambientDay;
    if(this.started && this.isAmbientBusy() && sameTrack(this.lastAmbient, emitter.name)) this.playAmbient(false);
    if(!await this.replace(emitter, name, load)) return;
    this.ambientFailed = false;
    if(this.started) this.playAmbient(true);
  }

  /** Give a stream its next track. False when another change came in while this one loaded. */
  private async replace(
    emitter: AmbientAudioEmitter, name: string, load: () => Promise<ArrayBuffer | undefined>
  ): Promise<boolean> {
    const token = {};
    this.loading.set(emitter, token);
    emitter.data = undefined as unknown as ArrayBuffer;
    emitter.name = name;
    let data: ArrayBuffer | undefined;
    try{
      data = name ? await load() : undefined;
    }catch(e){
      console.warn('AreaSoundtrack: could not load', name, e);
    }
    if(this.loading.get(emitter) !== token) return false;
    if(data) emitter.setData(data);
    return true;
  }

  /** Day turned to night or back. */
  setNight(night: boolean){
    if(night === this.night) return;
    const { musicDay, musicNight, ambientDay, ambientNight } = this.emitters;
    if(this.started){
      if(sameTrack(this.lastMusic, (this.night ? musicNight : musicDay).name)){
        this.playMusic(false);
        this.playMusic(true);
      }
      if(sameTrack(this.lastAmbient, (this.night ? ambientNight : ambientDay).name)){
        this.playAmbient(false);
        this.playAmbient(true);
      }
    }
    this.night = night;
  }

  /** A delay of 0 or less is ignored. */
  setMusicDelay(delayMs: number){
    if(delayMs > 0) this.musicDelayMs = delayMs;
  }

  /**
   * @param musicHeld music waits (a movie or a load screen has the sound)
   * @param ambientHeld the background sound waits (also under a menu)
   */
  update(deltaMs: number, musicHeld: boolean = false, ambientHeld: boolean = false){
    if(!this.started) return;
    if(!musicHeld && this.musicAllowed && !this.isMusicBusy()) this.updateMusicWait(deltaMs);
    if(!ambientHeld && this.ambientWanted && !this.isAmbientBusy()) this.playAmbient(true);
  }

  private updateMusicWait(deltaMs: number){
    if(this.waitMs === 0){
      if(this.battleWanted) this.waitMs = BATTLE_REPEAT_MS;
      else if(this.musicWanted) this.waitMs = this.musicDelayMs;
      return;
    }
    if(deltaMs < this.waitMs){
      this.waitMs -= deltaMs;
      return;
    }
    this.waitMs = 0;
    if(this.battleWanted) this.playBattle(true);
    else this.playMusic(true);
  }
}
