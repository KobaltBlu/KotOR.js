import type { Area } from "@engine/module/area/Area";
import { AudioEngine } from "@engine/audio/AudioEngine";
import { encodeShared, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedBody } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedTopic } from "@engine/multiplayer/shared/SharedView";
import { GameState } from "@engine/runtime/GameState";

const soundtrack = () => AudioEngine.GetAudioEngine().areaSoundtrack;

/** On the host: which music and background sound the area plays. */
export function areaSoundTopic(): SharedTopic[] {
  const { area } = GameState.module ?? {};
  if(!area) return [];
  const { musicWanted, battleWanted, ambientWanted } = soundtrack();
  const { music, ambient } = area.audio;
  const body = {
    // While a fight is on, the area's own music only waits for its turn.
    music: battleWanted || musicWanted, battle: battleWanted, ambient: ambientWanted,
    musicDay: music.day | 0, musicNight: music.night | 0, musicBattle: music.battle | 0, ambientDay: ambient.day | 0, ambientNight: ambient.night | 0,
  };
  return [{ key: 'area-sound', kind: SharedEvent.AreaSound, mark: Object.values(body).join(), encode: () => encodeShared(SharedEvent.AreaSound, body) }];
}

/** On the host: the sound objects scripts switch on and off. */
export function soundObjectsTopic(): SharedTopic[] {
  const { area } = GameState.module ?? {};
  if(!area) return [];
  const sounds = area.sounds.map((sound) => ({
    id: sound.id, isOn: !!sound.active, plays: sound.plays & 0xffff, volume: sound.volume & 0xff,
    x: sound.position.x, y: sound.position.y, z: sound.position.z,
  }));
  return [{
    key: 'sound-objects',
    kind: SharedEvent.SoundObjects,
    mark: sounds.map((s) => `${s.id}:${s.isOn ? 1 : 0}:${s.plays}:${s.volume}:${s.x},${s.y},${s.z}`).join('|'),
    encode: () => encodeShared(SharedEvent.SoundObjects, { sounds }),
  }];
}

/** On a guest: plays what the host's area plays. */
export class SoundFollower {
  /** How often the host had played each sound object when it last spoke. */
  #plays = new Map<number, number>();
  /** A new track takes a while to load and starts by itself, so changes run one after another. */
  #work: Promise<void> = Promise.resolve();

  showArea(body: SharedBody<SharedEvent.AreaSound>): Promise<void> {
    const { area } = GameState.module ?? {};
    if(area) this.#work = this.#work.then(() => this.#change(area, body)).catch((e: unknown) => console.error('Multiplayer: could not change the music', e));
    return this.#work;
  }

  async #change(area: Area, body: SharedBody<SharedEvent.AreaSound>): Promise<void> {
    const isHere = () => GameState.module?.area === area;
    const { music, ambient } = area.audio;
    if(isHere() && (music.day | 0) !== body.musicDay) await area.musicBackgroundDaySet(body.musicDay);
    if(isHere() && (music.night | 0) !== body.musicNight) await area.musicBackgroundNightSet(body.musicNight);
    if(isHere() && (music.battle | 0) !== body.musicBattle) await area.musicBattleSet(body.musicBattle);
    if(isHere() && (ambient.day | 0) !== body.ambientDay) await area.ambientSoundDaySet(body.ambientDay);
    if(isHere() && (ambient.night | 0) !== body.ambientNight) await area.ambientSoundNightSet(body.ambientNight);
    if(!isHere()) return;
    const track = soundtrack();
    if(track.battleWanted !== body.battle) area.playBattleMusic(body.battle);
    if(!body.battle && track.musicWanted !== body.music){
      if(body.music) area.musicBackgroundPlay();
      else area.musicBackgroundStop();
    }
    if(track.ambientWanted !== body.ambient){
      if(body.ambient) area.ambientSoundPlay();
      else area.ambientSoundStop();
    }
  }

  showObjects({ sounds }: SharedBody<SharedEvent.SoundObjects>): void {
    const mine = new Map((GameState.module?.area?.sounds ?? []).map((sound) => [sound.id, sound]));
    for(const { id, isOn, plays, volume, x, y, z } of sounds){
      const sound = mine.get(id);
      if(!sound) continue;
      const wasPlayed = this.#plays.has(id) && this.#plays.get(id) !== plays;
      this.#plays.set(id, plays);
      if(sound.volume !== volume) sound.setVolume(volume);
      const { position } = sound;
      if(Math.hypot(position.x - x, position.y - y, position.z - z) > 0.01) sound.setPosition(x, y, z);
      if(!isOn){
        if(sound.active) sound.stop();
      }else if(!sound.active || wasPlayed) sound.start();
    }
  }
}
