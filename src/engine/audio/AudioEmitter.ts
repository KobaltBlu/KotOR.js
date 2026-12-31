import { AudioEmitterType } from "@core/enums/audio/AudioEmitterType";
import { AudioEngineChannel } from "@core/enums/audio/AudioEngineChannel";
import { AudioPriorityGroup } from "@core/enums/audio/AudioPriorityGroup";
import { AudioEngine } from "@engine/audio/AudioEngine";
import { AudioLoader } from "@engine/audio/AudioLoader";
import { AudioClock } from "@engine/audio/AudioClock";
import { holdSource, moveSource, onOtherContext, pauseSource, releaseSource, resumeSource, startSource, stopSourceAt } from "@engine/audio/audioSourceTiming";
import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import {
  getPathBlockageWeight,
  obstructionVolumeScale,
  OBSTRUCTION_REUSE_AGE_MS,
  OBSTRUCTION_REUSE_DIST,
} from "@engine/pathfinding/pathBlockageWeight";

const GAIN_RAMP_TIME = 0.25;
const PRIORITY_GROUP_DEFAULT = 23;
/** Positional sounds play at their level to this power, which brings quiet ones up. */
const POSITIONAL_VOLUME_POWER = 0.6;
/** How far to one side a streamed sound can be, where 1 is one ear only. */
const MAX_STREAM_PAN = 0.9;

/** The groups that follow the voice volume; music streams and stingers follow the music volume. */
const VOICE_GROUPS: ReadonlySet<number> = new Set([
  AudioPriorityGroup.PLAYER_CHAT,
  AudioPriorityGroup.NON_PLAYER_CHAT,
  AudioPriorityGroup.LARGE_CREATURE_VOCALIZATIONS,
  AudioPriorityGroup.MEDIUM_AND_SMALL_CREATURE_VOCALIZATIONS,
  AudioPriorityGroup.BARK_BUBBLES,
]);
const MUSIC_GROUPS: ReadonlySet<number> = new Set([
  AudioPriorityGroup.MUSIC_STINGERS,
  AudioPriorityGroup.MUSIC_STREAMS,
]);

enum AudioEmitterState {
  STOPPED = 0,
  PLAYING = 1,
  FADING_OUT = 2,
  FADING_IN = 3,
}

/**
 * AudioEmitter class.
 * 
 * The AudioEmitter class is used in conjunction with AudioEngine class manage global and positional audio emitters in the game.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file AudioEmitter.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class AudioEmitter {
  isDestroyed: boolean;
  position: { x: number; y: number; z: number; } = {x: 0, y: 0, z: 0};
  engine: AudioEngine;
  gainNode: GainNode;
  pannerNode: PannerNode;
  mainNode: AudioNode;
  state: AudioEmitterState = AudioEmitterState.STOPPED;

  name: string = '';
  sounds: string[] = [];
  isActive: boolean = true;
  isLooping: boolean = false;
  /**
   * A looping placed sound. The games stream these, and a streamed sound fades
   * in a straight line with distance; every other sound drops off faster.
   */
  isStreamed: boolean = false;
  /** Plays only streamed sounds that are not placed ones: voices and dialogue. */
  private streamsVoices: boolean = false;
  /** Plays the voice lines of an emitter whose other sounds belong to another group. */
  private voiceEmitter?: AudioEmitter;
  /** Plays what its owner says in a one-liner, apart from its voice lines. */
  private speechEmitter?: AudioEmitter;
  /** Counts the lines asked for, so that one still loading gives way to a newer one. */
  private lineCount = 0;
  /**
   * UTS Continuous. When false, sequence stops after last sound
   * and deactivates (GetNextSound → SetIsActive(0)). Default true matches
   * prior wrap behavior for non-UTS emitters.
   */
  isContinuous: boolean = true;
  isRandom: boolean = false;
  isRandomPosition: boolean = false;
  randomX: number = 0;
  randomY: number = 0;
  randomZ: number = 0;
  interval: number = 0;
  intervalVariation: number = 0;
  minDistance: number = 0;
  maxDistance: number = 1;
  volume: number = 127;
  volumeVariation: number = 0;
  /** What the variation added to the volume of the sound playing now. */
  private volumeOffset: number = 0;
  /** Placed with its area: the first sound comes after a pause, not at once. */
  private waitBeforeFirst: boolean = false;
  soundIndex: number = 0;
  playbackRate: number = 1;
  playbackRateVariation: number = 0;
  /**
   * FixedVariance (UTS / SoundObjectSetFixedVariance).
   * Playback-rate multiplier in [0.5, 2]; in that range random pitch variance is ignored.
   */
  fixedVariance: number = 0;
  elevation: number = 0;

  priority: number = PRIORITY_GROUP_DEFAULT;
  priorityGroupVolume: number = 127;

  /** Held for sequenced/looping playback (start/playNextSound). */
  currentVoiceId: number = undefined;
  currentSound: AudioBufferSourceNode = undefined;
  /**
   * Bumped on each playStreamWave call so in-flight async loads that lose the
   * race do not start orphan BufferSources (bark/dialog VO pile-up).
   */
  private streamWaveGeneration: number = 0;
  buffers: Map<string, AudioBuffer> = new Map<string, AudioBuffer>();
  /** The same for sounds that are streamed: a sound of one name can be another file there. */
  private streamBuffers: Map<string, AudioBuffer> = new Map<string, AudioBuffer>();
  channel: AudioEngineChannel = AudioEngineChannel.SFX;
  type: AudioEmitterType = AudioEmitterType.GLOBAL;
  interationCount: number = 0;

  disabled: boolean = false;

  /** Sounds that play once are left out: the game is being run ahead, and they would all come at once. */
  static skipOneShots = false;

  /**
   * GetWithinRangeOfListener: positional sources are in range when
   * distance-to-listener <= maxDistance. Globals (2D) are always in range.
   */
  inListenerRange: boolean = true;

  /** Looping/sequenced emitter was culled or disabled and should restart when eligible. */
  pendingResume: boolean = false;
  /** When a list that found no voice goes on with its next sound, in context time. */
  private resumeAt: number = 0;
  /** When the sound that waits out its pause needs its voice, in context time. */
  private voiceDueAt: number | undefined;

  /** A sound in the world from a file named c_, n_ or p_: each new one cuts off the last, whoever makes it. */
  private static creatureSound: AudioBufferSourceNode | undefined;
  private static creatureSoundCount = 0;

  /**
   * Miles obstruction factor [0,1] on positional / streaming sources.
   * Gain multiplies by (1 − factor) — approximates AIL_set_sample_obstruction.
   */
  obstructionFactor: number = 0;

  /** Listener position used when obstructionFactor was last computed (reuse cache). */
  private obstructionListener = { x: 0, y: 0, z: 0 };

  /** Timestamp (ms) of last obstruction sample. */
  private obstructionSampleMs: number = 0;

  constructor (audioEngine: AudioEngine, channel: AudioEngineChannel = AudioEngineChannel.SFX) {
    this.isDestroyed = false;

    this.engine = audioEngine;
    this.channel = channel;

    this.position = {x: 0, y: 0, z: 0};
    this.gainNode = this.engine.audioCtx.createGain();
    this.pannerNode = this.engine.audioCtx.createPanner();
  }

  setVolume(volume: number = 127): AudioEmitter {
    this.volume = Math.max(0, Math.min(127, volume));
    if(this.gainNode){
      this.gainNode.gain.value = this.getVolume();
    }
    return this;
  }

  setPosition(x = 0, y = 0, z = 0): void {
    x = isNaN(x) ? this.position.x : x;
    y = isNaN(y) ? this.position.y : y;
    z = isNaN(z) ? this.position.z : z;

    // We need to cache the values below because setPosition stores the floats in a higher precision than Vector3
    // which could keep them from matching when compared
    if(this.position.x != x || this.position.y != y || this.position.z != z){
      this.position.x = x;
      this.position.y = y;
      this.position.z = z + this.elevation;
    }

    // Compare with what was last written, not the AudioParams: reading
    // .value crosses into the audio engine, and it holds float32s that never
    // equal the double position, so every emitter rewrote every tick.
    // A silent emitter (most creatures, most of the time) waits until it plays.
    if(this.currentSound || this.ffsounds.length) this.syncPannerPosition();

    if(this.currentVoiceId != null){
      this.engine?.priorityManager?.updateDistance(this.currentVoiceId, this.getListenerDistanceSq());
    }
    this.voiceEmitter?.setPosition(this.position.x, this.position.y, this.position.z);
    this.speechEmitter?.setPosition(this.position.x, this.position.y, this.position.z);
  }

  /** The panner position last written, so setPosition need not read the AudioParams back. */
  private pannerWritten: { node: AudioNode | null; x: number; y: number; z: number } = { node: null, x: NaN, y: NaN, z: NaN };

  /** Move the panner to the emitter; called before anything starts playing through it. */
  private syncPannerPosition(): void {
    if(!(this.mainNode instanceof PannerNode)) return;
    const px = this.position.x, py = this.position.y, pz = this.position.z + this.elevation;
    const written = this.pannerWritten;
    if(written.node !== this.mainNode || written.x !== px || written.y !== py || written.z !== pz){
      this.writePannerPosition(px, py, pz);
    }
  }

  private writePannerPosition(x: number, y: number, z: number): void {
    const panner = this.mainNode as PannerNode;
    for(const node of [panner, this.streamNode]){
      if(!node){ continue; }
      const at = node === this.streamNode || this.isStreamed ? this.streamPlace(x, y, z) : { x, y, z };
      node.positionX.value = at.x;
      node.positionY.value = at.y;
      node.positionZ.value = at.z;
    }
    const written = this.pannerWritten;
    written.node = panner; written.x = x; written.y = y; written.z = z;
  }

  /** How far ahead of the listener a place is: 1 straight ahead, 0 at the side, -1 behind. */
  private aheadOfListener(x: number, y: number, z: number): number {
    const from = this.engine?.listenerPosition, forward = this.engine?.listenerForward;
    if(!from || !forward){ return 1; }
    const dx = x - from.x, dy = y - from.y;
    const length = Math.hypot(dx, dy, z - from.z) * Math.hypot(forward.x, forward.y, forward.z);
    return length > 0.01 ? (dx * forward.x + dy * forward.y) / length : 1;
  }

  /**
   * Where the panner of a streamed sound goes. The games pan these themselves:
   * by the cosine of the angle rather than the angle, and never wholly to one
   * ear. The place is as far away as the real one.
   */
  private streamPlace(x: number, y: number, z: number): { x: number; y: number; z: number } {
    const from = this.engine?.listenerPosition, f = this.engine?.listenerForward, u = this.engine?.listenerUp;
    if(!from || !f || !u){ return { x, y, z }; }
    const right = { x: f.y * u.z - f.z * u.y, y: f.z * u.x - f.x * u.z, z: f.x * u.y - f.y * u.x };
    const forwardLength = Math.hypot(f.x, f.y, f.z), rightLength = Math.hypot(right.x, right.y, right.z);
    const dx = x - from.x, dy = y - from.y, dz = z - from.z;
    const distance = Math.hypot(dx, dy, dz);
    if(distance < 0.01 || !forwardLength || !rightLength){ return { x, y, z }; }
    const side = dx * right.x + dy * right.y + dz * right.z < 0 ? -1 : 1;
    const pan = side * Math.min(MAX_STREAM_PAN, 1 - Math.abs(this.aheadOfListener(x, y, z)));
    const ahead = distance * Math.cos(pan * Math.PI / 2) / forwardLength;
    const aside = distance * Math.sin(pan * Math.PI / 2) / rightLength;
    return { x: from.x + f.x * ahead + right.x * aside, y: from.y + f.y * ahead + right.y * aside, z: from.z + f.z * ahead + right.z * aside };
  }

  /** Second panner, for the streamed sounds (voices) of an emitter whose other sounds are not. */
  private streamNode?: PannerNode;
  private streamGain?: GainNode;

  private dropStreamNode(): void {
    try{ this.streamNode?.disconnect(); }catch(e){}
    try{ this.streamGain?.disconnect(); }catch(e){}
    this.streamNode = undefined;
    this.streamGain = undefined;
  }

  /** The node a sound plays into: streamed sounds fade differently with distance. */
  private outputFor(streamed: boolean): AudioNode {
    if(!streamed || this.isStreamed || this.type !== AudioEmitterType.POSITIONAL || !(this.mainNode instanceof PannerNode)){ return this.mainNode; }
    if(!this.streamNode){
      this.streamNode = this.engine.audioCtx.createPanner();
      this.setPannerDistances(this.streamNode, true);
      const at = this.streamPlace(this.mainNode.positionX.value, this.mainNode.positionY.value, this.mainNode.positionZ.value);
      this.streamNode.positionX.value = at.x;
      this.streamNode.positionY.value = at.y;
      this.streamNode.positionZ.value = at.z;
      this.streamGain = this.engine.audioCtx.createGain();
      this.streamGain.gain.value = this.streamLift();
      this.streamNode.connect(this.streamGain);
      this.streamGain.connect(this.gainNode);
    }
    return this.streamNode;
  }

  setDisabled(disabled: boolean): void {
    if(disabled == this.disabled){
      return;
    }
    this.disabled = disabled;
    this.voiceEmitter?.setDisabled(disabled);
    this.speechEmitter?.setDisabled(disabled);
    if(disabled){
      // Room hide / disable: hard-stop and free priority slots (ShutDownSource).
      const wantsResume = this.isLooping || this.sounds.length > 0;
      this.suspendForCullOrDisable(wantsResume);
      return;
    }
    if(this.gainNode && this.engine){
      const now = this.engine.audioCtx.currentTime;
      this.gainNode.gain.cancelScheduledValues(now);
      this.gainNode.gain.setValueAtTime(this.gainNode.gain.value, now);
      this.gainNode.gain.linearRampToValueAtTime(this.getVolume(), now + GAIN_RAMP_TIME);
    }
    this.tryResumeAfterCullOrDisable();
  }

  setPriorityGroupId(priorityGroupId: number): void {
    const output = this.channelInput();
    this.priority = priorityGroupId;
    if(this.gainNode && this.channelInput() !== output){
      this.setChannel(this.channel);
    }
    const priorityGroup = GameState.SWRuleSet.getPriorityGroupById(priorityGroupId);
    this.priorityGroupVolume = Math.max(0, Math.min(127, priorityGroup?.volume ?? 127));
    if(this.gainNode){
      this.gainNode.gain.value = this.getVolume();
    }
    this.playbackRateVariation = priorityGroup?.playbackvariance ?? 0;
    this.setMinDistance(priorityGroup?.maxvolumedist ?? 0);
    this.setMaxDistance(priorityGroup?.minvolumedist ?? 0);
  }

  setMinDistance(minDistance: number): void {
    this.minDistance = Math.max(0, minDistance);
    this.applyPannerDistances();
  }

  setMaxDistance(maxDistance: number): void {
    this.maxDistance = Math.max(this.minDistance, maxDistance);
    this.applyPannerDistances();
  }

  /**
   * Full level up to minDistance. Beyond it a sound plays at
   * minDistance / distance, and stops past maxDistance (updateListenerRange).
   * A streamed sound falls in a straight line to silence at maxDistance.
   */
  applyPannerDistances(): void {
    if(!(this.mainNode instanceof PannerNode)){ return; }
    this.setPannerDistances(this.mainNode, this.isStreamed);
    if(this.streamNode){
      this.setPannerDistances(this.streamNode, true);
    }
  }

  private setPannerDistances(panner: PannerNode, streamed: boolean): void {
    const minD = Math.max(0.01, this.minDistance || 0.01);
    const maxD = Math.max(minD, this.maxDistance || minD);
    panner.panningModel = 'equalpower';
    panner.distanceModel = streamed ? 'linear' : 'inverse';
    panner.refDistance = minD;
    panner.maxDistance = maxD;
    panner.rolloffFactor = 1;
  }

  getPriorityFadeTime(): number {
    return this.engine?.priorityManager?.getGroupFadeTimeSeconds(this.priority)
      ?? GameState.SWRuleSet.getPriorityGroupById(this.priority)?.getFadeTimeSeconds?.()
      ?? 0;
  }

  getListenerDistanceSq(): number {
    const lx = this.engine?.listenerPosition?.x ?? 0;
    const ly = this.engine?.listenerPosition?.y ?? 0;
    const lz = this.engine?.listenerPosition?.z ?? 0;
    const dx = this.position.x - lx;
    const dy = this.position.y - ly;
    const dz = (this.position.z + this.elevation) - lz;
    return dx * dx + dy * dy + dz * dz;
  }

  /**
   * GetWithinRangeOfListener.
   * Non-positional (2D) always true; else distance <= maxDistance.
   */
  isWithinListenerRange(): boolean {
    if(this.type !== AudioEmitterType.POSITIONAL){
      return true;
    }
    const maxD = Math.max(0, this.maxDistance);
    return this.getListenerDistanceSq() <= maxD * maxD;
  }

  /**
   * Called from AudioEngine.update — cull / resume positional emitters.
   */
  updateListenerRange(): void {
    if(this.isDestroyed){
      return;
    }
    if(this.voiceDueAt !== undefined && this.getCurrentTime() >= this.voiceDueAt){
      this.claimVoice();
    }
    if(this.type !== AudioEmitterType.POSITIONAL){
      if(this.pendingResume) this.tryResumeAfterCullOrDisable();
      return;
    }
    const inRange = this.isWithinListenerRange();
    if(inRange && inRange === this.inListenerRange){ this.updateStreamLift(); }
    if(inRange === this.inListenerRange){
      if(inRange && this.pendingResume && !this.disabled && this.isActive){
        this.tryResumeAfterCullOrDisable();
      }
      return;
    }
    this.inListenerRange = inRange;
    if(!inRange){
      const wantsResume = this.isLooping || this.sounds.length > 0;
      this.suspendForCullOrDisable(wantsResume);
    }else if(!this.disabled){
      // Going out of range turned the level down; a door or a creature has no
      // sound of its own to resume that would turn it up again.
      if(this.gainNode){
        this.gainNode.gain.value = this.getVolume();
      }
      if(this.isActive){
        this.tryResumeAfterCullOrDisable();
      }
    }
  }

  /**
   * OcclusionRender / PlaySourceOn3DVoice obstruction sample.
   * Non-positional sources stay at factor 0.
   * @returns true if a fresh GetObstructionFactor was run (for per-frame budget).
   */
  updateObstruction(force = false): boolean {
    if(this.isDestroyed || this.type !== AudioEmitterType.POSITIONAL){
      if(this.obstructionFactor !== 0){
        this.obstructionFactor = 0;
        if(this.gainNode) this.gainNode.gain.value = this.getVolume();
      }
      return false;
    }
    if(this.disabled || !this.inListenerRange){
      return false;
    }

    const lx = this.engine?.listenerPosition?.x ?? 0;
    const ly = this.engine?.listenerPosition?.y ?? 0;
    const lz = this.engine?.listenerPosition?.z ?? 0;
    const now = AudioClock.nowMs();

    // GetClosestRecentSound: reuse if positions within 0.5 and age < 175ms.
    if(!force && this.obstructionSampleMs > 0){
      const age = now - this.obstructionSampleMs;
      if(age < OBSTRUCTION_REUSE_AGE_MS){
        const dLx = lx - this.obstructionListener.x;
        const dLy = ly - this.obstructionListener.y;
        const dLz = lz - this.obstructionListener.z;
        if(dLx * dLx + dLy * dLy + dLz * dLz < OBSTRUCTION_REUSE_DIST * OBSTRUCTION_REUSE_DIST){
          return false;
        }
      }
    }

    // Prefer a nearby emitter's recent sample (GetClosestRecentSound across playing list).
    const reused = this.engine?.findRecentObstruction?.(
      this.position.x, this.position.y, this.position.z + this.elevation,
      lx, ly, lz, now
    );
    let factor: number;
    let computed = false;
    if(reused != null){
      factor = reused;
    }else{
      const area = GameState.module?.area;
      factor = getPathBlockageWeight(
        area,
        { x: this.position.x, y: this.position.y, z: this.position.z + this.elevation },
        { x: lx, y: ly, z: lz }
      );
      computed = true;
    }

    this.obstructionListener.x = lx;
    this.obstructionListener.y = ly;
    this.obstructionListener.z = lz;
    this.obstructionSampleMs = now;
    if(factor !== this.obstructionFactor){
      this.obstructionFactor = factor;
      if(this.gainNode){
        this.gainNode.gain.value = this.getVolume();
      }
    }else{
      this.obstructionFactor = factor;
    }
    return computed;
  }

  /** Expose last sample for GetClosestRecentSound reuse across emitters. */
  getObstructionSample(): {
    sx: number; sy: number; sz: number;
    lx: number; ly: number; lz: number;
    ms: number; factor: number;
  } | null {
    if(this.obstructionSampleMs <= 0) return null;
    return {
      sx: this.position.x,
      sy: this.position.y,
      sz: this.position.z + this.elevation,
      lx: this.obstructionListener.x,
      ly: this.obstructionListener.y,
      lz: this.obstructionListener.z,
      ms: this.obstructionSampleMs,
      factor: this.obstructionFactor,
    };
  }

  private suspendForCullOrDisable(wantsResume: boolean): void {
    const resume = wantsResume && (this.state === AudioEmitterState.PLAYING || !!this.currentSound || this.pendingResume);
    this.stop(0);
    this.pendingResume = resume;
    this.stopAllFireAndForget();
    this.releaseCurrentVoice();
    this.engine?.priorityManager?.releaseAllForOwner(this);
    if(this.gainNode && this.engine){
      this.gainNode.gain.cancelScheduledValues(this.engine.audioCtx.currentTime);
      this.gainNode.gain.value = 0;
    }
  }

  private tryResumeAfterCullOrDisable(): void {
    if(this.isDestroyed || this.disabled || !this.isActive){ return; }
    if(this.type === AudioEmitterType.POSITIONAL && !this.isWithinListenerRange()){ return; }
    if(!this.pendingResume && this.state === AudioEmitterState.PLAYING){ return; }
    if(!this.sounds.length){ return; }
    if(this.resumeAt && this.getCurrentTime() < this.resumeAt){ return; }
    // A loop comes back once there is a voice for it, and cuts off no other of its group.
    if(this.isLooping && !this.acquireVoice(true, { waiting: true }).ok){
      this.pendingResume = true;
      return;
    }
    this.pendingResume = false;
    this.inListenerRange = true;
    if(this.gainNode){
      this.gainNode.gain.value = this.getVolume();
    }
    this.begin(this.isLooping);
  }

  /** Give the sound that is starting its voice. Without one it stops, and waits. */
  private claimVoice(): boolean {
    this.voiceDueAt = undefined;
    if(!this.isLooping) this.releaseCurrentVoice();
    const acquired = this.acquireVoice(true);
    if(!acquired.ok) this.awaitVoice(acquired.waits);
    return acquired.ok;
  }

  /**
   * No voice was free, or it went to another sound. A loop comes back when
   * there is one; a list goes on to its next sound when this one would have ended.
   */
  private awaitVoice(waits = true): void {
    const length = this.buffers.get(this.sounds[this.soundIndex])?.duration || 0;
    const played = this.interationCount;
    const ending = this.state === AudioEmitterState.FADING_OUT;
    this.stop(0);
    if(ending || !this.isActive || !this.sounds.length){ return; }
    if(this.isLooping){
      this.pendingResume = waits;
      return;
    }
    if(!this.advanceToNextSound()){
      this.isActive = false;
      return;
    }
    this.interationCount = Math.max(1, played);
    this.resumeAt = this.getCurrentTime() + length + this.getDelayInSeconds();
    this.pendingResume = true;
  }

  private stopAllFireAndForget(): void {
    for(let i = this.ffsounds.length - 1; i >= 0; i--){
      const sound = this.ffsounds[i];
      try{
        sound.onended = undefined;
        sound.disconnect();
        sound.stop(0);
      }catch(e){}
      this.releaseVoiceId((sound as any).__priorityVoiceId);
    }
    const hadSounds = this.ffsounds.length > 0;
    this.ffsounds.length = 0;
    if(hadSounds) this.onOneShotGone?.();
  }

  async load(): Promise<void> {
    if(onOtherContext(this.gainNode, this.engine?.audioCtx)){
      // Made before the engine changed context (a machinima take started or ended).
      this.gainNode = this.engine.audioCtx.createGain();
      this.pannerNode = this.engine.audioCtx.createPanner();
    }
    this.gainNode.gain.value = this.getVolume();

    switch(this.type){
      case AudioEmitterType.POSITIONAL:
        this.dropStreamNode();
        this.mainNode = this.engine.audioCtx.createPanner();
        this.setPosition( this.position.x, this.position.y, this.position.z + this.elevation );
        this.applyPannerDistances();
        this.mainNode.connect(this.gainNode);
      break;
      case AudioEmitterType.GLOBAL:
        this.mainNode = this.gainNode;
        this.inListenerRange = true;
      break;
    }

    this.setChannel(this.channel);

    if(this.engine){
      this.engine.addEmitter(this);
    }

    for(let i = 0; i < this.sounds.length; i++){
      await this.loadSounds(i);
    }
    if(this.isDestroyed) return;
    // Sounds without a usable file have no turn in the list.
    this.sounds = this.sounds.filter((resRef) => this.buffers.has(resRef));
    this.waitBeforeFirst = true;
    if(this.isActive && this.isWithinListenerRange() && !this.disabled){
      this.begin();
    }else if(this.isActive && this.sounds.length){
      this.pendingResume = true;
      this.inListenerRange = this.isWithinListenerRange();
    }
  }

  /** The bus the sound plays on: a game sound's group decides which volume setting it follows. */
  private bus(){
    switch(this.channel){
      case AudioEngineChannel.VO: return AudioEngine.voChannel;
      case AudioEngineChannel.MUSIC: return AudioEngine.musicChannel;
      case AudioEngineChannel.MOVIE: return AudioEngine.movieChannel;
      case AudioEngineChannel.GUI: return AudioEngine.guiChannel;
    }
    if(VOICE_GROUPS.has(this.priority)){ return AudioEngine.voChannel; }
    return MUSIC_GROUPS.has(this.priority) ? AudioEngine.musicChannel : AudioEngine.sfxChannel;
  }

  private channelInput(): AudioNode | undefined {
    const bus = this.bus();
    // Effects and ambience enter the SFX channel apart.
    const part = bus === AudioEngine.sfxChannel ? this.engine?.getSfxInput?.(this.priority) : undefined;
    return part ?? bus?.getGainNode();
  }

  setChannel(channel: AudioEngineChannel): void {
    this.channel = channel;

    if(!this.gainNode){ return; }

    try{
      this.gainNode.disconnect();
    }catch(e){
      console.error(e);
    }

    const input = this.channelInput();
    if(input) this.gainNode.connect(input);
  }

  async loadSounds(soundIndex = 0): Promise<void> {
    if(soundIndex >= this.sounds.length){
      return;
    }

    const resRef = this.sounds[soundIndex];
    try{
      const data = await (this.isStreamed ? AudioLoader.LoadStreamSound(resRef) : AudioLoader.LoadSound(resRef));
      try{
        await this.addSound(resRef, data);
      }catch(e){
        console.error('AudioEmitter', 'Sound not added to emitter', resRef);
      }
    }catch(e){
      console.error('AudioEmitter', 'Sound not found', resRef);
    }
  }

  ffsounds: AudioBufferSourceNode[] = [];

  /** A oneshot finished: free it and its voice. Reads the source from the event, so it still works after the source is moved to another context. */
  /** Told whenever a one-off sound is gone: played out, cut off for another, or out of earshot. */
  onOneShotGone?: () => void;

  private onFireAndForgetEnded = (event: Event): void => {
    const sound = event.target as AudioBufferSourceNode;
    try{ sound.disconnect(); }catch(e){}
    try{ sound.stop(0); }catch(e){}
    const index = this.ffsounds.indexOf(sound);
    if(index >= 0) this.ffsounds.splice(index, 1);
    this.releaseVoiceId((sound as any).__priorityVoiceId);
    this.onOneShotGone?.();
  };

  /** Play a sound, or hold it at its start while the game's sounds are paused. */
  private beginSource(source: AudioBufferSourceNode, streamed: boolean, when: number): void {
    // It may have moved while silent.
    this.syncPannerPosition();
    source.connect(this.outputFor(streamed));
    startSource(source, when);
    if(this.engine.isHeld?.(this)) holdSource(source);
  }

  /** Stop every sound where it is while the game's sounds are paused, or let them play on from there. */
  setHeld(held: boolean): void {
    for(const source of [this.currentSound, ...this.ffsounds]){
      if(!source){ continue; }
      if(held){
        holdSource(source);
      }else if(this.mainNode && !(source === this.currentSound && this.pausedSound)){
        releaseSource(source, this.outputFor(!!(source as any).__streamed));
      }
    }
  }

  /**
   * Move this emitter's nodes, and any sound it is playing, onto the engine's
   * current audio context (machinima takes swap it for a frame-stepped one).
   * Sounds carry on from where they were. Does nothing if already there.
   */
  rebindContext(): void {
    const ctx = this.engine?.audioCtx;
    if(!this.gainNode || !onOtherContext(this.gainNode, ctx)){ return; }
    const oldGain = this.gainNode;
    const oldMain = this.mainNode;
    const gainValue = oldGain.gain.value;
    try{ oldGain.disconnect(); }catch(e){}
    this.gainNode = ctx.createGain();
    this.gainNode.gain.value = gainValue;
    this.pannerNode = ctx.createPanner();
    this.dropStreamNode();
    if(oldMain && oldMain !== oldGain){
      try{ oldMain.disconnect(); }catch(e){}
      this.mainNode = ctx.createPanner();
      this.applyPannerDistances();
      this.writePannerPosition(this.position.x, this.position.y, this.position.z + this.elevation);
      this.mainNode.connect(this.gainNode);
    }else if(oldMain){
      this.mainNode = this.gainNode;
    }
    this.setChannel(this.channel);
    if(!this.mainNode){
      // Not loaded yet: nothing can be playing.
      return;
    }
    if(this.currentSound){
      this.currentSound = moveSource(this.currentSound, this.outputFor(!!(this.currentSound as any).__streamed));
    }
    this.ffsounds = this.ffsounds.map((sound) => moveSource(sound, this.outputFor(!!(sound as any).__streamed)));
  }

  private acquireVoice(
    holdAcrossSequence: boolean,
    { onStolen, ...kind }: { onStolen?: () => void; stream?: boolean; oneShot?: boolean; waiting?: boolean } = {},
  ): { ok: boolean; voiceId?: number; waits?: boolean } {
    const manager = this.engine?.priorityManager;
    if(!manager){ return { ok: true }; }

    if(holdAcrossSequence && this.currentVoiceId != null){
      manager.updateDistance(this.currentVoiceId, this.getListenerDistanceSq());
      return { ok: true, voiceId: this.currentVoiceId };
    }

    const result = manager.tryAcquire({
      owner: this,
      groupId: this.priority,
      distanceSq: this.getListenerDistanceSq(),
      is3D: this.type === AudioEmitterType.POSITIONAL,
      stream: this.isStreamed,
      looping: this.isLooping,
      ...kind,
      onStolen: onStolen ?? (() => {
        // A hard stop, no fade.
        if(holdAcrossSequence){
          this.awaitVoice();
        }else{
          this.disposeCurrentSound();
          this.releaseCurrentVoice();
        }
      }),
    });
    if(!result.allowed){
      return { ok: false, waits: result.waits };
    }
    if(holdAcrossSequence){
      this.currentVoiceId = result.voiceId;
    }
    return { ok: true, voiceId: result.voiceId };
  }

  private releaseCurrentVoice(): void {
    if(this.currentVoiceId == null){ return; }
    this.engine?.priorityManager?.release(this.currentVoiceId);
    this.currentVoiceId = undefined;
  }

  private releaseVoiceId(voiceId: number | undefined): void {
    if(voiceId == null){ return; }
    if(voiceId === this.currentVoiceId){
      this.releaseCurrentVoice();
      return;
    }
    this.engine?.priorityManager?.release(voiceId);
  }

  private stopFireAndForgetByVoiceId(voiceId: number | undefined): void {
    if(voiceId == null){ return; }
    for(let i = this.ffsounds.length - 1; i >= 0; i--){
      const sound = this.ffsounds[i];
      if((sound as any).__priorityVoiceId !== voiceId){ continue; }
      try{
        sound.onended = undefined;
        sound.disconnect();
        sound.stop(0);
      }catch(e){}
      this.ffsounds.splice(i, 1);
      this.onOneShotGone?.();
      break;
    }
    this.releaseVoiceId(voiceId);
  }

  /** The one place in the world for creature sounds goes to a new one. Returns its number. */
  private static takeCreatureSound(): number {
    const last = AudioEmitter.creatureSound;
    AudioEmitter.creatureSound = undefined;
    const ended = last?.onended;
    if(last && ended){
      last.onended = undefined;
      ended.call(last, { target: last } as unknown as Event);
    }
    return ++AudioEmitter.creatureSoundCount;
  }

  /**
   * @param streamed - a creature's voice line, or 'voice' for a spoken one, which has its own folders.
   * Files named c_, n_ or p_ are streamed too when they have a place in the world.
   */
  async playSoundFireAndForget(resRef = '', streamed: boolean | 'voice' = false): Promise<AudioBufferSourceNode>{
    this.rebindContext();
    if(resRef == '****' || !resRef?.length){ return; }
    if(this.disabled || AudioEmitter.skipOneShots){ return; }
    const isCreatureSound = !streamed && this.type === AudioEmitterType.POSITIONAL && /^[cnp]_/i.test(resRef);
    const isStream = !!streamed || isCreatureSound;
    const creatureSound = isCreatureSound ? AudioEmitter.takeCreatureSound() : 0;
    if(!this.isWithinListenerRange()){ return; }
    // PlaySourceOn3DVoice obstruction sample for oneshots.
    this.updateObstruction(true);
    const line = this.lineCount;
    try{
      const kept = isStream ? this.streamBuffers : this.buffers;
      let buffer: AudioBuffer = kept.get(resRef);
      if(!buffer){
        const data = await (streamed === 'voice' ? AudioLoader.LoadStreamWave(resRef.toLowerCase())
          : isStream ? AudioLoader.LoadStreamSound(resRef)
          : AudioLoader.LoadSound(resRef));
        buffer = await this.addSound(resRef, data, kept);
      }
      if(line !== this.lineCount){ return; }
      if(creatureSound && creatureSound !== AudioEmitter.creatureSoundCount){ return; }

      if(!buffer){
        console.error('AudioEmitter', 'Sound not found', resRef);
        return;
      }

      const holder: { voiceId?: number; sound?: AudioBufferSourceNode; dead?: boolean } = {};
      const acquired = this.acquireVoice(false, { stream: isStream, oneShot: true, onStolen: () => {
        holder.dead = true;
        if(holder.sound){
          this.stopFireAndForgetByVoiceId(holder.voiceId);
        }else{
          this.releaseVoiceId(holder.voiceId);
        }
      } });
      if(!acquired.ok || holder.dead){
        return;
      }
      holder.voiceId = acquired.voiceId;
      if(holder.dead){
        this.releaseVoiceId(holder.voiceId);
        return;
      }

      const sound: AudioBufferSourceNode = this.engine.audioCtx.createBufferSource();
      (sound as any).name = resRef;
      (sound as any).__priorityVoiceId = holder.voiceId;
      holder.sound = sound;

      if(holder.dead){
        this.releaseVoiceId(holder.voiceId);
        return;
      }

      this.ffsounds.push(sound);

      (sound as any).__streamed = isStream;
      sound.buffer = buffer;
      if(!isStream) sound.playbackRate.value = this.getPlaybackRate();
      this.beginSource(sound, isStream, this.engine.audioCtx.currentTime);
      sound.onended = this.onFireAndForgetEnded;
      if(creatureSound) AudioEmitter.creatureSound = sound;
      return sound;
    }catch(e){
      console.error('AudioEmitter', 'Failed to play sound', resRef);
      console.error(e);
    }
    return;
  }

  /** A creature's voice line: its own group, so it follows the voice volume whatever else plays here. */
  async playVoiceLine(resRef: string, priorityGroupId: number): Promise<AudioBufferSourceNode>{
    this.voiceEmitter = this.lineEmitter(this.voiceEmitter, this.type, priorityGroupId);
    return this.voiceEmitter.playLine(resRef);
  }

  /** What the owner says in a one-liner: heard at the same level wherever it stands. */
  async playSpeech(resRef: string, priorityGroupId: number): Promise<AudioBufferSourceNode>{
    this.speechEmitter = this.lineEmitter(this.speechEmitter, AudioEmitterType.GLOBAL, priorityGroupId);
    return this.speechEmitter.playLine(resRef, 'voice');
  }

  /** Each new line cuts off the last. */
  private playLine(resRef: string, streamed: true | 'voice' = true): Promise<AudioBufferSourceNode>{
    this.lineCount++;
    this.stopAllFireAndForget();
    return this.playSoundFireAndForget(resRef, streamed);
  }

  private lineEmitter(current: AudioEmitter | undefined, type: AudioEmitterType, priorityGroupId: number): AudioEmitter {
    let voice = current;
    if(!voice){
      voice = new AudioEmitter(this.engine);
      voice.type = type;
      voice.streamsVoices = true;
      voice.disabled = this.disabled;
      voice.setPosition(this.position.x, this.position.y, this.position.z);
      voice.setPriorityGroupId(priorityGroupId);
      voice.load();
    }else if(voice.priority !== priorityGroupId){
      voice.setPriorityGroupId(priorityGroupId);
    }
    return voice;
  }

  async playSound(resRef = ''): Promise<AudioBufferSourceNode>{
    this.rebindContext();
    if(resRef == '****' || !resRef?.length){ return; }
    if(this.disabled || !this.isWithinListenerRange()){ return; }
    if(AudioEmitter.skipOneShots && !this.isLooping){ return; }
    this.disposeCurrentSound();
    this.releaseCurrentVoice();

    const acquired = this.acquireVoice(false, { oneShot: !this.isLooping });
    if(!acquired.ok){
      return;
    }
    this.currentVoiceId = acquired.voiceId;

    //attempt to load from the buffer cache
    if(this.buffers.has(resRef)){
      this.currentSound = this.engine.audioCtx.createBufferSource();
      this.currentSound.buffer = this.buffers.get(resRef);
      (this.currentSound as any).name = resRef;
      this.currentSound.loop = this.isLooping;
      this.currentSound.playbackRate.value = this.getPlaybackRate();
      this.beginSource(this.currentSound, false, this.engine.audioCtx.currentTime);
      if(!this.isLooping){
        this.currentSound.onended = () => {
          this.releaseCurrentVoice();
          this.currentSound = null;
        };
      }
      return this.currentSound;
    }
    
    //load from disk
    try{
      const data = await AudioLoader.LoadSound(resRef);
      try{
        const buffer = await this.addSound(resRef, data);
        this.currentSound = this.engine.audioCtx.createBufferSource();
        this.currentSound.buffer = buffer;
        (this.currentSound as any).name = resRef;
        this.currentSound.loop = this.isLooping;
        this.currentSound.playbackRate.value = this.getPlaybackRate();
        this.beginSource(this.currentSound, false, this.engine.audioCtx.currentTime);
        if(!this.isLooping){
          this.currentSound.onended = () => {
            this.releaseCurrentVoice();
            this.currentSound = null;
          };
        }
        return this.currentSound;
      }catch(e){
        console.log('AudioEmitter', 'Sound not added to emitter', resRef);
        console.error(e);
        this.releaseCurrentVoice();
      }
    }catch(e){
      console.log('AudioEmitter', 'Sound not found', resRef);
      this.releaseCurrentVoice();
    }
  }

  /** Where the current sound was paused, and what waits for its end. */
  private pausedSound: { offset: number; onended: AudioBufferSourceNode['onended'] } | undefined;

  /** Hold the current sound where it is until `resumeCurrentSound`. */
  pauseCurrentSound(){
    if(!this.currentSound || this.pausedSound){ return; }
    const onended = this.currentSound.onended;
    this.pausedSound = { offset: pauseSource(this.currentSound), onended };
  }

  /** Play a paused sound on. Returns the source it now plays from. */
  resumeCurrentSound(): AudioBufferSourceNode {
    const paused = this.pausedSound;
    this.pausedSound = undefined;
    if(paused && this.currentSound && this.mainNode){
      this.currentSound = resumeSource(this.currentSound, paused.offset, this.outputFor(!!(this.currentSound as any).__streamed));
      this.currentSound.onended = paused.onended;
      if(this.engine.isHeld?.(this)) holdSource(this.currentSound);
    }
    return this.currentSound;
  }

  async playStreamWave(resRef =''): Promise<AudioBufferSourceNode> {
    this.rebindContext();
    const generation = ++this.streamWaveGeneration;
    this.pausedSound = undefined;
    this.disposeCurrentSound();
    this.releaseCurrentVoice();

    const acquired = this.acquireVoice(false, { stream: true });
    if(!acquired.ok){
      console.warn('AudioEmitter', 'playStreamWave denied by priority manager', resRef, 'group', this.priority);
      return;
    }
    this.currentVoiceId = acquired.voiceId;
    this.streamsVoices = true;

    // Ensure emitter gain is current (load may have been long ago; duck/mute may have changed buses).
    if(this.gainNode){
      this.gainNode.gain.value = this.getVolume();
    }

    const begin = (buffer: AudioBuffer) => {
      if(generation !== this.streamWaveGeneration){
        // Newer playStreamWave already released our voice at call start.
        return;
      }
      if(!this.mainNode){
        console.warn('AudioEmitter', 'playStreamWave: mainNode not loaded', resRef);
        this.releaseCurrentVoice();
        return;
      }
      // Drop any source that slipped in while we were awaiting load.
      this.disposeCurrentSound();
      this.currentSound = this.engine.audioCtx.createBufferSource();
      this.currentSound.buffer = buffer;
      (this.currentSound as any).name = resRef;
      (this.currentSound as any).__streamed = true;
      this.beginSource(this.currentSound, true, this.engine.audioCtx.currentTime);
      this.currentSound.onended = () => {
        if(generation === this.streamWaveGeneration){
          this.releaseCurrentVoice();
          this.currentSound = null;
        }
      };
      return this.currentSound;
    };

    //attempt to load from the buffer cache
    if(this.streamBuffers.has(resRef)){
      return begin(this.streamBuffers.get(resRef));
    }
    
    //load from disk
    try{
      const data = await AudioLoader.LoadStreamWave(resRef);
      if(generation !== this.streamWaveGeneration){
        return;
      }
      try{
        const buffer = await this.addSound(resRef, data, this.streamBuffers);
        if(generation !== this.streamWaveGeneration){
          return;
        }
        return begin(buffer);
      }catch(e: any){
        if(generation === this.streamWaveGeneration){
          console.log('AudioEmitter', 'Sound not added to emitter', resRef);
          this.releaseCurrentVoice();
        }
        throw e;
      }
    }catch(e){
      if(generation === this.streamWaveGeneration){
        console.log('AudioEmitter', 'Failed to locate StreamWave', resRef);
        this.releaseCurrentVoice();
      }
      throw e;
    }
  }

  /** Play the list from its first sound, now. */
  start(): void {
    this.soundIndex = 0;
    this.waitBeforeFirst = false;
    this.begin();
  }

  /** Play from where the list is. */
  private begin(hasVoice = false): void {
    if(!this.sounds.length){
      return;
    }
    if(this.disabled || !this.isWithinListenerRange()){
      this.pendingResume = true;
      return;
    }
    this.pendingResume = false;
    this.inListenerRange = true;
    this.resumeAt = 0;
    this.voiceDueAt = undefined;
    this.state = AudioEmitterState.PLAYING;
    this.disposeCurrentSound();
    if(!hasVoice) this.releaseCurrentVoice();
    this.interationCount = 0;
    // PlaySourceOn3DVoice samples obstruction before resume.
    this.updateObstruction(true);
    this.gainNode.gain.setValueAtTime(this.getVolume(), this.getCurrentTime());
    this.playNextSound();
  }

  getRandomVariation(value: number): number {
    return ( Math.random() * (value * 2) ) - value;
  }

  /**
   * Advance playlist index after a oneshot ends. The list plays in order; a
   * random one is shuffled each time it starts over, so every sound has one turn a round.
   * @returns false when Continuous=0 and the list is exhausted (empty resref).
   */
  advanceToNextSound(): boolean {
    if(!this.sounds.length){ return false; }
    this.soundIndex++;
    if(this.soundIndex >= this.sounds.length){
      if(!this.isContinuous){
        this.soundIndex = Math.max(0, this.sounds.length - 1);
        return false;
      }
      if(this.isRandom) this.shuffleSounds();
      this.soundIndex = 0;
    }
    return true;
  }

  private shuffleSounds(): void {
    for(let i = this.sounds.length - 1; i > 0; i--){
      const j = Math.floor(Math.random() * (i + 1));
      [this.sounds[i], this.sounds[j]] = [this.sounds[j], this.sounds[i]];
    }
  }

  getNextSoundIndex(): number {
    this.advanceToNextSound();
    return this.soundIndex;
  }

  getDelayInSeconds(): number {
    if(!this.interval || (this.interationCount == 0 && !this.waitBeforeFirst)) return 0;
    return Math.max(0, this.interval + this.getRandomVariation(this.intervalVariation)) / 1000;
  }

  getPlaybackRate(): number {
    // : FixedVariance in [0.5, 2] replaces random pitch (helper).
    const fv = this.fixedVariance;
    if(Number.isFinite(fv) && fv >= 0.5 && fv <= 2){
      return this.playbackRate * fv;
    }
    return this.playbackRate + this.getPitchVariation(this.playbackRateVariation);
  }

  /** Half the time up by as much as the variation, half the time down by as much as half of it. */
  getPitchVariation(variation: number): number {
    return Math.random() < 0.5 ? Math.random() * variation : Math.random() * variation * -0.5;
  }

  /** The area's ambient level turns down area-wide ambience and flat single sounds. */
  followsAmbientScale(): boolean {
    return this.priority === AudioPriorityGroup.LOOPING_AREAWIDE_AMBIENTS
      || (this.priority === AudioPriorityGroup.SINGLE_SHOT_GLOBAL && this.type !== AudioEmitterType.POSITIONAL);
  }

  /**
   * The "2D3D Bias" setting: below 1 turns sounds in the world down, above 1
   * turns flat ones down (KotOR only). Streamed sounds keep their level.
   */
  private getBiasScale(): number {
    const bias = AudioEngine.Bias2D3D;
    if(this.isStreamed || this.streamsVoices){ return 1; }
    if(this.type === AudioEmitterType.POSITIONAL){ return Math.min(1, bias); }
    return bias > 1 && GameState.GameKey !== GameEngineType.TSL ? 2 - bias : 1;
  }

  /** The player's volume setting this emitter's bus applies after it. */
  private busLevel(): number {
    const level = this.bus()?.getGain?.();
    return level > 0 ? level : 1;
  }

  /**
   * What puts a streamed sound's straight fade with distance (its panner) and
   * whatever stands in the way on the curve positional sounds play on. Behind
   * the listener it is up to an eighth quieter.
   */
  private streamLift(): number {
    const blocked = Math.max(0.01, obstructionVolumeScale(this.obstructionFactor));
    const minD = this.minDistance, maxD = this.maxDistance;
    const left = maxD > minD ? (maxD - Math.sqrt(this.getListenerDistanceSq())) / (maxD - minD) : 1;
    const ahead = this.aheadOfListener(this.position.x, this.position.y, this.position.z + this.elevation);
    return Math.pow(blocked * Math.max(0.01, Math.min(1, left)), POSITIONAL_VOLUME_POWER - 1)
      * Math.pow(1 + Math.min(0, ahead) / 8, POSITIONAL_VOLUME_POWER);
  }

  private appliedLift = 1;

  /** Follow the listener with the streamed sound's distance curve. */
  private updateStreamLift(): void {
    if(!this.isStreamed && !this.streamGain){ return; }
    if(this.mainNode instanceof PannerNode){
      this.writePannerPosition(this.position.x, this.position.y, this.position.z + this.elevation);
    }
    const lift = this.streamLift();
    if(this.streamGain){ this.streamGain.gain.value = lift; }
    if(!this.isStreamed || !this.gainNode || Math.abs(lift - this.appliedLift) < 0.01){ return; }
    this.gainNode.gain.value *= lift / this.appliedLift;
    this.appliedLift = lift;
  }

  getVolume(): number {
    if(this.disabled){
      return 0;
    }
    let gain = Math.max(0, Math.min(127, this.volume + (this.volumeOffset || 0))) / 127;
    gain *= this.priorityGroupVolume / 127;
    if(this.engine && this.followsAmbientScale()){
      gain *= this.engine.currentAmbientScale;
    }
    gain *= this.getBiasScale();
    // oneshot SetVolume does not multiply by K2 music/ambient duck scale
    // (only streaming SetVolume does for music/4/5).
    // A sound with a place in the world plays on a curve: everything that sets
    // its level, the player's volume too, goes to the power 0.6. The bus
    // applies that volume itself, so it is taken out again here.
    if(this.type === AudioEmitterType.POSITIONAL){
      const bus = this.busLevel();
      gain = Math.pow(Math.max(0, gain * bus), POSITIONAL_VOLUME_POWER) / bus;
      gain *= obstructionVolumeScale(this.obstructionFactor);
      if(this.isStreamed){
        this.appliedLift = this.streamLift();
        gain *= this.appliedLift;
      }
    }
    return gain;
  }

  getCurrentSoundName(): string {
    return this.currentSound ? (this.currentSound as any).name || '' : '';
  }

  isPlayingSound(resRef: string): boolean {
    return this.getCurrentSoundName() == resRef;
  }

  playNextSound(): void {
    this.rebindContext();
    if(this.isDestroyed || this.state == AudioEmitterState.FADING_OUT)
      return;

    if(this.disabled || !this.isWithinListenerRange()){
      this.pendingResume = true;
      this.suspendForCullOrDisable(true);
      return;
    }
    
    this.disposeCurrentSound();

    if(!this.sounds.length){
      return;
    }

    const delay = this.getDelayInSeconds();
    if(delay > 0){
      // It needs no voice until its pause is over.
      if(!this.isLooping) this.releaseCurrentVoice();
      this.voiceDueAt = this.getCurrentTime() + delay;
    }else if(!this.claimVoice()){
      return;
    }

    const resRef = this.sounds[this.soundIndex];
    this.interationCount++;
    this.waitBeforeFirst = false;
    // Loops play at their exact volume.
    this.volumeOffset = this.isLooping ? 0 : this.getRandomVariation(this.volumeVariation);
    this.currentSound = this.engine.audioCtx.createBufferSource();
    this.currentSound.buffer = this.buffers.get(resRef);
    this.currentSound.loop = (this.sounds.length == 1 && this.isLooping);
    (this.currentSound as any).name = resRef;
    this.currentSound.playbackRate.value = this.getPlaybackRate();
    this.gainNode.gain.value = this.getVolume();

    if(this.type == AudioEmitterType.POSITIONAL && (this.mainNode instanceof PannerNode)){
      // The random position range is never used by either game.
      this.writePannerPosition(this.position.x, this.position.y, this.position.z + this.elevation);
    }

    const canExecuteCallback = !this.currentSound?.loop;
    this.currentSound.onended = canExecuteCallback ? () => {
      if(!!this.currentSound?.loop || !this.isActive || this.isDestroyed){
        return;
      }
      if(!this.advanceToNextSound()){
        // Continuous=0 at end of list → SetIsActive(0).
        this.isActive = false;
        this.state = AudioEmitterState.STOPPED;
        this.disposeCurrentSound();
        this.releaseCurrentVoice();
        return;
      }
      this.playNextSound();
    } : undefined;
    this.beginSource(this.currentSound, false, this.engine.audioCtx.currentTime + delay);
  }

  async addSound(resRef: string, data: Uint8Array, kept: Map<string, AudioBuffer> = this.buffers): Promise<AudioBuffer> {
    if(!data){
      console.error('AudioEmitter.addSound: No audio data present');
      throw new Error('No audio data present');
    }
    
    try{
      const buffer: AudioBuffer = await this.engine.audioCtx.decodeAudioData(data.buffer as ArrayBuffer );
      kept.set(resRef, buffer);
      return buffer;
    }catch(e: any){
      console.error('AudioEmitter.addSound: Failed to decodeAudioData');
      if (e.name === 'DataCloneError') {
        console.error('AudioEmitter.addSound: ArrayBuffer is detached. This usually happens when the buffer was transferred to another context.');
      }
      console.error(e);
      throw e;
    }
  }

  disposeCurrentSound(): void {
    if(!this.currentSound){
      return;
    }
    try{
      this.currentSound.onended = undefined;
      this.currentSound.disconnect();
      this.currentSound.stop(0);
    }catch(e: any) { 
      console.error('Failed to disconnect sound', e);
    }
    this.currentSound = null;
  }

  getCurrentTime(): number {
    return this.engine.audioCtx.currentTime;
  }

  stop(fadeTime: number = 0): void {
    fadeTime = Math.max(0, fadeTime);
    const isInstant = fadeTime <= 0;

    if(this.isDestroyed)
      return;

    this.pendingResume = false;
    this.resumeAt = 0;
    this.voiceDueAt = undefined;
    
    if(!this.currentSound){
      this.releaseCurrentVoice();
      this.state = AudioEmitterState.STOPPED;
      this.interationCount = 0;
      return;
    }

    if(isInstant){
      this.state = AudioEmitterState.STOPPED;
      this.interationCount = 0;
      this.disposeCurrentSound();
      this.releaseCurrentVoice();
      return;
    }
    this.state = AudioEmitterState.FADING_OUT;
    const now = this.getCurrentTime();
    const fadeEndTime = now + fadeTime;
    this.gainNode.gain.setValueAtTime(this.gainNode.gain.value, now);
    this.gainNode.gain.linearRampToValueAtTime(0, fadeEndTime);
      
    if(this.currentSound){
      this.currentSound.onended = () => {
        this.state = AudioEmitterState.STOPPED;
        this.interationCount = 0;
        this.disposeCurrentSound();
        this.releaseCurrentVoice();
      };
      stopSourceAt(this.currentSound, fadeEndTime);
    }
  }

  destroy(): void {
    this.buffers.clear();
    this.streamBuffers.clear();
    this.interationCount = 0;
    this.isDestroyed = true;
    this.voiceEmitter?.destroy();
    this.speechEmitter?.destroy();
    this.pendingResume = false;
    this.disposeCurrentSound();
    this.stopAllFireAndForget();
    this.releaseCurrentVoice();
    this.engine?.priorityManager?.releaseAllForOwner(this);
    if(!this.engine){ return; }
    this.engine.removeEmitter(this);
  }

}
