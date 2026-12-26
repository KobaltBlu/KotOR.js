import { AudioEmitterType } from "@core/enums/audio/AudioEmitterType";
import { AudioPriorityGroup } from "@core/enums/audio/AudioPriorityGroup";
import { AudioEmitter } from "@engine/audio/AudioEmitter";
import { AudioEngine } from "@engine/audio/AudioEngine";

type Position = { x: number; y: number; z: number };

/** The looping sound of a lasting effect. It follows the target until it is stopped. */
export class EffectLoopSound {
  private emitter: AudioEmitter | undefined;

  constructor(private readonly resRef: string){}

  /** The sound in a visualeffects.2da cell, or undefined for an empty one. */
  static fromCell(cell: unknown): EffectLoopSound | undefined {
    const resRef = String(cell ?? '').trim();
    return !resRef || resRef.startsWith('***') ? undefined : new EffectLoopSound(resRef);
  }

  update(position: Position){
    // An area change destroys every emitter; an effect carried along starts again.
    if(!this.emitter || this.emitter.isDestroyed){
      const emitter = new AudioEmitter(AudioEngine.GetAudioEngine());
      emitter.type = AudioEmitterType.POSITIONAL;
      emitter.isLooping = true;
      emitter.sounds = [this.resRef];
      emitter.setPriorityGroupId(AudioPriorityGroup.NORMAL_SPELL_EFFECTS);
      emitter.setPosition(position.x, position.y, position.z);
      this.emitter = emitter;
      void emitter.load();
      return;
    }
    this.emitter.setPosition(position.x, position.y, position.z);
  }

  stop(){
    this.emitter?.destroy();
    this.emitter = undefined;
  }
}
