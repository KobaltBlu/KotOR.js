import { AudioPriorityGroup } from '@core/enums/audio/AudioPriorityGroup';
import type { DLGNode } from '@engine/dialog/DLGNode';
import type { GameObject } from '@engine/module/game-object/GameObject';

/**
 * Say a one-liner. Only the voice and the lips: neither game puts the words on
 * screen. Everyone has a voice of their own, so a line stops only what the
 * same speaker was still saying.
 */
export async function sayOneLiner(speaker: GameObject, entry: DLGNode): Promise<void> {
  const resref = entry.getBarkSoundResRef();
  if(!resref || !speaker.audioEmitter) return;
  entry.speaker = speaker;
  const [voice] = await Promise.all([
    speaker.audioEmitter.playSpeech(resref, AudioPriorityGroup.NON_PLAYER_CHAT),
    entry.loadLIP(resref),
  ]);
  // Without the voice the lips stay still.
  if(!voice) entry.resetLIP();
}
