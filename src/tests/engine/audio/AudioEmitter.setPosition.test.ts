/**
 * @jest-environment node
 *
 * setPosition writes the panner only when the position changes and something
 * is playing, without reading the AudioParams back.
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { SWRuleSet: { getPriorityGroupById: (): undefined => undefined }, module: undefined as unknown },
}));
jest.mock('@engine/audio/AudioLoader', () => ({ AudioLoader: { LoadSound: jest.fn() } }));

/** An AudioParam that counts reads and writes of .value. */
class CountingParam {
  reads = 0; writes = 0; private v = 0;
  get value(): number { this.reads++; return this.v; }
  set value(v: number) { this.writes++; this.v = Math.fround(v); }
}
class FakePanner {
  positionX = new CountingParam(); positionY = new CountingParam(); positionZ = new CountingParam();
}
(globalThis as unknown as { PannerNode: unknown }).PannerNode = FakePanner;

import { AudioEmitter } from '@engine/audio/AudioEmitter';

function emitter(): { e: AudioEmitter; panner: FakePanner } {
  const engine = { audioCtx: { createGain: () => ({ gain: { value: 1 } }), createPanner: () => new FakePanner() } };
  const e = new AudioEmitter(engine as unknown as ConstructorParameters<typeof AudioEmitter>[0]);
  const panner = new FakePanner();
  e.mainNode = panner as unknown as AudioNode;
  e.currentSound = {} as AudioBufferSourceNode;
  return { e, panner };
}

describe('AudioEmitter.setPosition', () => {
  it('writes once for a position that does not change, and never reads back', () => {
    const { e, panner } = emitter();
    for (let i = 0; i < 5; i++) e.setPosition(1.1, 2.2, 3.3);
    expect(panner.positionX.writes).toBe(1);
    expect(panner.positionX.reads + panner.positionY.reads + panner.positionZ.reads).toBe(0);
    expect(panner.positionZ.value).toBeCloseTo(3.3, 5);
  });

  it('writes again when the position moves', () => {
    const { e, panner } = emitter();
    e.setPosition(1, 2, 3);
    e.setPosition(1, 2, 4);
    expect(panner.positionZ.writes).toBe(2);
    expect(panner.positionZ.value).toBe(4);
  });

  it('leaves a silent panner alone, and moves it with a one-shot sound', () => {
    const { e, panner } = emitter();
    e.currentSound = undefined;
    e.setPosition(1, 2, 3);
    expect(panner.positionX.writes).toBe(0);
    e.ffsounds.push({} as AudioBufferSourceNode);
    e.setPosition(1, 2, 3);
    expect([panner.positionX.value, panner.positionY.value, panner.positionZ.value]).toEqual([1, 2, 3]);
  });
});
