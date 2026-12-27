import { GameState } from "@engine/runtime/GameState";
import type { SWPriorityGroup } from "@engine/rules/SWPriorityGroup";
import { AudioClock } from "@engine/audio/AudioClock";

export interface AudioPriorityAcquireOptions {
  /** Opaque owner (AudioEmitter, AmbientAudioEmitter, etc.). */
  owner: object;
  /** prioritygroups.2da row index. */
  groupId: number;
  /** Squared distance to listener (reserved; same-group preempt is list-order). */
  distanceSq?: number;
  /**
   * Placed in the world, or flat: each kind has its own voices.
   * Positional emitters → true; globals / streaming → false.
   */
  is3D?: boolean;
  /** Streamed: music, area ambience, voices and looping placed sounds. */
  stream?: boolean;
  looping?: boolean;
  /** Plays once and is done, so the rest of its group never cuts it off. */
  oneShot?: boolean;
  /** A loop trying again: it only takes a free place in its group. */
  waiting?: boolean;
  /** Called when this voice is stolen to make room for a new request. */
  onStolen: () => void;
}

export interface AudioPriorityAcquireResult {
  allowed: boolean;
  voiceId?: number;
  /** Refused, but a loop may try again. */
  waits?: boolean;
}

export interface AudioPriorityVoice {
  id: number;
  owner: object;
  groupId: number;
  startTime: number;
  distanceSq: number;
  is3D: boolean;
  stream: boolean;
  looping: boolean;
  oneShot: boolean;
  onStolen: () => void;
}

/** The "Number 2D Voices" and "Number 3D Voices" sound settings: what they are when not set, which is also the least they can be. */
export const DEFAULT_2D_VOICES = 24;
export const DEFAULT_3D_VOICES = 16;
export const MAX_VOICES = 64;

/**
 * prioritygroups.2da voice allocator.
 *
 * Behavior:
 * - LoadPriorityGroups — 2DA → priority group table
 * - A group at maxplaying: interrupt==0 deny, else the newest of its sounds makes
 * way. One that plays only once is never cut off for that: it plays out beside the new one.
 * - AddToPlayingList / RemoveFromPlayingList — group count ±1
 * - Flat sounds, sounds in the world and streams have separate voices. When they
 * run out, the sound of the worst priority (highest number) makes way; among
 * streams only a looping one does.
 * - GetPriorityGroup — invalid id clamps to row 0x17 (DEFAULT)
 *
 * Volume: source copies group volume byte at construct; emitters multiply
 * emitterVolume/127 * groupVolume/127 (and ambient scale for SFX).
 */
export class AudioPriorityManager {
  private nextId = 1;
  private voices = new Map<number, AudioPriorityVoice>();
  /** Insertion-ordered ids per group (newest at end). */
  private byGroup = new Map<number, number[]>();
  /** Flat sounds at once. */
  max2DVoices: number = DEFAULT_2D_VOICES >> 1;
  /** Sounds in the world at once. */
  max3DVoices: number = DEFAULT_3D_VOICES;
  /** Streams at once: music, area ambience, voices and looping placed sounds. */
  maxStreams: number = DEFAULT_2D_VOICES - (DEFAULT_2D_VOICES >> 1);

  /** Take the voice settings. Flat sounds get half of the 2D voices, streams the rest. */
  setVoiceCounts(voices2D: number, voices3D: number): void {
    const within = (count: number, least: number) => Number.isFinite(count) ? Math.max(least, Math.min(MAX_VOICES, Math.trunc(count))) : least;
    const flat = within(voices2D, DEFAULT_2D_VOICES);
    this.max2DVoices = flat >> 1;
    this.maxStreams = flat - (flat >> 1);
    this.max3DVoices = within(voices3D, DEFAULT_3D_VOICES);
  }

  /**
   * Combined soft budget (tests / legacy). Setting splits evenly across 2D/3D.
   * @deprecated Prefer max2DVoices / max3DVoices.
   */
  get maxGlobalVoices(): number {
    return this.max2DVoices + this.max3DVoices;
  }
  set maxGlobalVoices(n: number){
    const total = Math.max(0, n | 0);
    this.max2DVoices = Math.floor(total / 2);
    this.max3DVoices = Math.ceil(total / 2);
  }

  getVoiceCount(groupId: number): number {
    return this.byGroup.get(groupId)?.length ?? 0;
  }

  getActiveVoiceCount(): number {
    return this.voices.size;
  }

  getPoolVoiceCount(is3D: boolean): number {
    let n = 0;
    for(const voice of this.voices.values()){
      if(!voice.stream && voice.is3D === is3D) n++;
    }
    return n;
  }

  getStreamCount(): number {
    let n = 0;
    for(const voice of this.voices.values()){
      if(voice.stream) n++;
    }
    return n;
  }

  getGroup(groupId: number): SWPriorityGroup | undefined {
    return GameState.SWRuleSet?.getPriorityGroupById?.(groupId);
  }

  getGroupFadeTimeSeconds(groupId: number): number {
    return this.getGroup(groupId)?.getFadeTimeSeconds?.() ?? 0;
  }

  tryAcquire(options: AudioPriorityAcquireOptions): AudioPriorityAcquireResult {
    const groupId = options.groupId | 0;
    const group = this.getGroup(groupId);
    const maxPlaying = group?.maxplaying ?? 255;
    const unlimited = !group || group.isUnlimited() || maxPlaying >= 255;
    const distanceSq = Number.isFinite(options.distanceSq) ? options.distanceSq as number : 0;
    const is3D = !!options.is3D;
    const stream = !!options.stream;
    const ids = this.byGroup.get(groupId);

    if(!unlimited && ids && ids.length >= maxPlaying){
      if(options.waiting || !group.canPreemptSameGroup()){
        return { allowed: false, waits: true };
      }
      const newest = this.pickNewest(ids, stream);
      if(newest && !newest.oneShot) this.stealVoice(newest);
    }

    const full = stream ? this.getStreamCount() >= this.maxStreams
      : this.getPoolVoiceCount(is3D) >= (is3D ? this.max3DVoices : this.max2DVoices);
    if(full){
      if(stream && options.waiting){
        return { allowed: false, waits: true };
      }
      const requesterPriority = group?.priority ?? 255;
      const victim = this.pickWorstPriority(requesterPriority, is3D, stream);
      if(!victim){
        return { allowed: false, waits: !stream };
      }
      this.stealVoice(victim);
    }

    const voiceId = this.nextId++;
    const voice: AudioPriorityVoice = {
      id: voiceId,
      owner: options.owner,
      groupId,
      startTime: AudioClock.nowMs(),
      distanceSq,
      is3D,
      stream,
      looping: !!options.looping,
      oneShot: !!options.oneShot,
      onStolen: options.onStolen,
    };
    this.voices.set(voiceId, voice);
    let list = this.byGroup.get(groupId);
    if(!list){
      list = [];
      this.byGroup.set(groupId, list);
    }
    list.push(voiceId);
    return { allowed: true, voiceId };
  }

  updateDistance(voiceId: number, distanceSq: number): void {
    const voice = this.voices.get(voiceId);
    if(!voice){ return; }
    voice.distanceSq = distanceSq;
  }

  release(voiceId: number | undefined | null): void {
    if(voiceId == null){ return; }
    const voice = this.voices.get(voiceId);
    if(!voice){ return; }
    this.voices.delete(voiceId);
    const list = this.byGroup.get(voice.groupId);
    if(list){
      const idx = list.indexOf(voiceId);
      if(idx >= 0){
        list.splice(idx, 1);
      }
      if(!list.length){
        this.byGroup.delete(voice.groupId);
      }
    }
  }

  releaseAllForOwner(owner: object): void {
    const toRelease: number[] = [];
    for(const voice of this.voices.values()){
      if(voice.owner === owner){
        toRelease.push(voice.id);
      }
    }
    for(let i = 0; i < toRelease.length; i++){
      this.release(toRelease[i]);
    }
  }

  clear(): void {
    this.voices.clear();
    this.byGroup.clear();
  }

  /** The sound of a group that started last. Streams only make way for streams. */
  private pickNewest(ids: number[], stream: boolean): AudioPriorityVoice | undefined {
    for(let i = ids.length - 1; i >= 0; i--){
      const voice = this.voices.get(ids[i]);
      if(voice && voice.stream === stream){
        return voice;
      }
    }
    return undefined;
  }

  /** Of the voices of the same kind with a worse priority than the new sound's, the worst. */
  private pickWorstPriority(requesterPriority: number, is3D: boolean, stream: boolean): AudioPriorityVoice | undefined {
    let best: AudioPriorityVoice | undefined;
    let bestPriority = 0;
    for(const voice of this.voices.values()){
      if(voice.stream !== stream || (stream ? !voice.looping : voice.is3D !== is3D)) continue;
      const g = this.getGroup(voice.groupId);
      const p = g?.priority ?? 255;
      if(requesterPriority < p && bestPriority < p){
        best = voice;
        bestPriority = p;
      }
    }
    return best;
  }

  private stealVoice(voice: AudioPriorityVoice): void {
    try{
      voice.onStolen();
    }catch(e){
      console.error('AudioPriorityManager', 'onStolen failed', e);
    }
    this.release(voice.id);
  }
}
