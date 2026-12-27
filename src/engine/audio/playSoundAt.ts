import type { Vector3 } from "@math";
import { AudioEmitterType } from "@core/enums/audio/AudioEmitterType";
import type { AudioPriorityGroup } from "@core/enums/audio/AudioPriorityGroup";
import { AudioEmitter } from "@engine/audio/AudioEmitter";
import { AudioEngine } from "@engine/audio/AudioEngine";

/**
 * Play a sound once at a point in the area. It belongs to no object, so it
 * neither cuts off nor is cut off by anyone's voice.
 *
 * @file playSoundAt.ts
 */
export async function playSoundAt(resRef: string, position: Vector3, group: AudioPriorityGroup): Promise<void> {
  const engine = AudioEngine.GetAudioEngine();
  if(!engine) return;
  const emitter = new AudioEmitter(engine);
  emitter.type = AudioEmitterType.POSITIONAL;
  emitter.setPriorityGroupId(group);
  emitter.setPosition(position.x, position.y, position.z);
  // The sound can be cut off as well as play out. Wait a moment before removing
  // the emitter: the engine may be going through its emitters right now.
  emitter.onOneShotGone = () => {
    emitter.onOneShotGone = undefined;
    void Promise.resolve().then(() => emitter.destroy());
  };
  await emitter.load();
  const sound = await emitter.playSoundFireAndForget(resRef);
  if(!sound) emitter.destroy();
}
