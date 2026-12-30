/**
 * @jest-environment node
 *
 * How loud a sound in the world is at a distance. Ordinary sounds play at
 * near / distance and stop past the far distance; streamed ones (looping placed
 * sounds and voices) fall in a straight line to silence there.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { SWRuleSet: { getPriorityGroupById: (): undefined => undefined }, module: undefined as unknown },
}));
jest.mock('@engine/audio/AudioLoader', () => ({ AudioLoader: { LoadSound: jest.fn(async () => new Uint8Array(1)), LoadStreamSound: jest.fn(async () => new Uint8Array(1)), LoadStreamWave: jest.fn(async () => new Uint8Array(1)) } }));

class FakeNode {
  outputs: unknown[] = [];
  connect(to: unknown){ this.outputs.push(to); }
  disconnect(){ this.outputs.length = 0; }
}
class FakePanner extends FakeNode {
  positionX = { value: 0 }; positionY = { value: 0 }; positionZ = { value: 0 };
  distanceModel = ''; panningModel = ''; refDistance = 1; maxDistance = 10000; rolloffFactor = 1;
  /** The Web Audio distance formulas. */
  level(distance: number): number {
    const { refDistance: near, maxDistance: far, rolloffFactor: k } = this;
    if(this.distanceModel === 'linear') return 1 - k * (Math.min(Math.max(distance, near), far) - near) / (far - near);
    return near / (near + k * (Math.max(distance, near) - near));
  }
}
class FakeSource extends FakeNode { playbackRate = { value: 1 }; start(){} stop(){} }
(globalThis as unknown as { PannerNode: unknown }).PannerNode = FakePanner;

import { AudioEmitter } from '@engine/audio/AudioEmitter';
import { AudioEngine } from '@engine/audio/AudioEngine';
import { AudioEmitterType } from '@core/enums/audio/AudioEmitterType';

const listener = { x: 0, y: 0, z: 0 };
function emitter(streamed = false): AudioEmitter {
  const engine = {
    listenerPosition: listener,
    currentAmbientScale: 1,
    audioCtx: {
      currentTime: 0,
      createGain: () => Object.assign(new FakeNode(), { gain: { value: 1, cancelScheduledValues(){}, setValueAtTime(){} } }),
      createPanner: () => new FakePanner(),
      createBufferSource: () => new FakeSource(),
      decodeAudioData: async () => ({}),
    },
  };
  const e = new AudioEmitter(engine as unknown as ConstructorParameters<typeof AudioEmitter>[0]);
  e.type = AudioEmitterType.POSITIONAL;
  e.isStreamed = streamed;
  e.mainNode = new FakePanner() as unknown as AudioNode;
  e.setMinDistance(3);
  e.setMaxDistance(30);
  return e;
}
const main = (e: AudioEmitter) => e.mainNode as unknown as FakePanner;
const into = (source: AudioBufferSourceNode) => (source as unknown as FakeSource).outputs[0] as FakePanner;

describe('sound level at a distance', () => {
  beforeEach(() => { Object.assign(listener, { x: 0, y: 0, z: 0 }); });

  it('is near / distance for an ordinary sound', () => {
    const p = main(emitter());
    expect(p.level(2)).toBe(1);
    expect(p.level(6)).toBeCloseTo(0.5);
    expect(p.level(16.5)).toBeCloseTo(0.18, 2);
    expect(p.level(30)).toBeCloseTo(0.1);
  });

  it('falls in a straight line for a looping placed sound', () => {
    const p = main(emitter(true));
    expect(p.level(3)).toBe(1);
    expect(p.level(16.5)).toBeCloseTo(0.5);
    expect(p.level(30)).toBe(0);
  });

  it('is a straight line for a voice from an emitter whose other sounds are ordinary', async () => {
    const e = emitter();
    e.setPosition(4, 5, 6);
    const step = await e.playSoundFireAndForget('fs_metal1');
    const voice = await e.playSoundFireAndForget('n_guard_att1', true);
    expect(into(step)).toBe(main(e));
    expect(into(voice).level(16.5)).toBeCloseTo(0.5);
    expect(into(voice).positionX.value).toBe(4);
    // It moves with the emitter and takes later distances.
    e.setPosition(7, 5, 6);
    e.setMaxDistance(57);
    expect(into(voice).positionX.value).toBe(7);
    expect(into(voice).level(30)).toBeCloseTo(0.5);
    // Through a level of its own, which bends its fade.
    expect((into(voice).outputs[0] as FakeNode).outputs[0]).toBe(e.gainNode);
    // Voice files are streamed however they are asked for.
    expect(into(await e.playSoundFireAndForget('c_rancor_hit1'))).toBe(into(voice));
    expect(into(await e.playSoundFireAndForget('cb_sh_sword1'))).toBe(main(e));
  });

  it('brings quiet sounds up on a curve, the volume setting included', () => {
    const e = emitter();
    e.volume = 63.5;
    e.priorityGroupVolume = 127;
    expect(e.getVolume()).toBeCloseTo(0.5 ** 0.6);
    const before = AudioEngine.sfxChannel;
    try{
      AudioEngine.sfxChannel = { getGain: () => 0.25 } as unknown as typeof before;
      // The bus turns it down by the setting again.
      expect(e.getVolume() * 0.25).toBeCloseTo((0.5 * 0.25) ** 0.6);
    }finally{
      AudioEngine.sfxChannel = before;
    }
    e.type = AudioEmitterType.GLOBAL;
    expect(e.getVolume()).toBeCloseTo(0.5);
  });

  it('bends the fade of a streamed sound the same way', () => {
    const e = emitter(true);
    e.setPosition(16.5, 0, 0);
    e.updateListenerRange();
    expect(main(e).level(16.5) * e.gainNode.gain.value).toBeCloseTo(0.5 ** 0.6);
    listener.x = 13.5;
    e.updateListenerRange();
    expect(e.gainNode.gain.value).toBeCloseTo(1);
  });

  it('comes back to its level when the listener walks back into range', () => {
    const e = emitter();
    e.updateListenerRange();
    listener.x = 40;
    e.updateListenerRange();
    expect(e.gainNode.gain.value).toBe(0);
    listener.x = 5;
    e.updateListenerRange();
    expect(e.gainNode.gain.value).toBe(1);
  });
});
