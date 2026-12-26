import { AudioEmitterType } from "@core/enums/audio/AudioEmitterType";
import { AudioPriorityGroup } from "@core/enums/audio/AudioPriorityGroup";
import { AudioEmitter } from "@engine/audio/AudioEmitter";
import { AudioEngine } from "@engine/audio/AudioEngine";

type SoundPoint = { x: number; y: number; z: number };

/** The sound columns of a powered baseitems.2da row. */
export type PoweredItemSounds = {
  powerUpSound: string;
  powerDownSound: string;
  poweredSound: string;
};

function hasSound(resRef: string): boolean {
  return !!resRef && resRef !== '****';
}

/**
 * The sounds of a powered weapon such as a lightsaber: one as it turns on, a
 * hum for as long as it stays on, one as it turns off. As in both games the
 * hum is heard from where the weapon was turned on.
 *
 * @file PoweredItemSound.ts
 */
export class PoweredItemSound {
  private emitter?: AudioEmitter;
  private ready?: Promise<void>;
  private on = false;

  constructor(private readonly sounds: PoweredItemSounds) {}

  /** Whether the weapon hums. A module change ends every sound, and the hum with it. */
  get isOn(): boolean {
    return this.on && !this.emitter?.isDestroyed;
  }

  /**
   * @param transition - play the turning on or off sound as well as start or stop the hum
   */
  async setOn(on: boolean, at: SoundPoint, transition = true): Promise<void> {
    if(on === this.isOn){ return; }
    this.on = on;
    if(!on){
      this.stopHum();
      if(!transition || !hasSound(this.sounds.powerDownSound)){ return; }
    }
    const emitter = this.getEmitter();
    if(!emitter){ return; }
    emitter.setPosition(at.x, at.y, at.z);
    await this.ready;
    if(emitter.isDestroyed){ return; }
    // Going out of earshot turned the level down.
    emitter.setVolume(emitter.volume);
    if(this.on && on){
      emitter.isActive = true;
      emitter.start();
    }
    if(transition){
      await emitter.playSoundFireAndForget(on ? this.sounds.powerUpSound : this.sounds.powerDownSound);
    }
  }

  dispose(): void {
    this.on = false;
    this.emitter?.destroy();
    this.emitter = undefined;
    this.ready = undefined;
  }

  private stopHum(): void {
    if(!this.emitter || this.emitter.isDestroyed){ return; }
    this.emitter.isActive = false;
    this.emitter.pendingResume = false;
    this.emitter.stop();
  }

  private getEmitter(): AudioEmitter | undefined {
    if(this.emitter && !this.emitter.isDestroyed){ return this.emitter; }
    const engine = AudioEngine.GetAudioEngine();
    if(!engine){ return undefined; }
    const emitter = new AudioEmitter(engine);
    emitter.type = AudioEmitterType.POSITIONAL;
    emitter.setPriorityGroupId(AudioPriorityGroup.SINGLE_SHOT_GLOBAL);
    emitter.isLooping = true;
    emitter.isActive = false;
    emitter.sounds = hasSound(this.sounds.poweredSound) ? [this.sounds.poweredSound] : [];
    this.emitter = emitter;
    this.ready = emitter.load();
    return emitter;
  }
}
