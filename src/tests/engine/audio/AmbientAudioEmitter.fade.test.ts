/**
 * A fade out ends the music it began on, not music started after it.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { AmbientAudioEmitter } from '@engine/audio/AmbientAudioEmitter';

const gain = () => ({ value: 1, cancelScheduledValues(){}, setValueAtTime(){}, linearRampToValueAtTime(){} });
const audioCtx: any = {
  currentTime: 0,
  createGain: () => ({ gain: gain(), context: audioCtx, connect(){}, disconnect(){} }),
  createBufferSource: () => ({ context: audioCtx, connect(){}, disconnect(){}, start(){}, stop(){} }),
  decodeAudioData: async () => ({ duration: 60 }),
};

let emitter: AmbientAudioEmitter;
beforeEach(async () => {
  jest.useFakeTimers();
  emitter = new AmbientAudioEmitter({ audioCtx } as any);
  emitter.setData(new ArrayBuffer(8)).setDestination(audioCtx.createGain());
  await emitter.play();
});
afterEach(() => { jest.useRealTimers(); });

describe('AmbientAudioEmitter.fadeOutAndStop', () => {
  it('stops the music it faded', async () => {
    const done = emitter.fadeOutAndStop(0.5);
    await jest.advanceTimersByTimeAsync(600);
    await done;
    expect(emitter.playing).toBe(false);
  });

  it('leaves music that started meanwhile alone', async () => {
    const done = emitter.fadeOutAndStop(0.5);
    await jest.advanceTimersByTimeAsync(100);
    await emitter.play();
    await jest.advanceTimersByTimeAsync(600);
    await done;
    expect(emitter.playing).toBe(true);
  });
});
