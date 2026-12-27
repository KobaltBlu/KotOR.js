/**
 * @jest-environment node
 *
 * Placed sounds: when the first one plays, how loud, from where, and what a
 * missing file does.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { SWRuleSet: { getPriorityGroupById: (): undefined => undefined }, module: undefined as unknown },
}));
jest.mock('@engine/audio/AudioLoader', () => ({ AudioLoader: {
  LoadSound: jest.fn(async (name: string) => { if(name === 'missing') throw new Error('not found'); return new Uint8Array(1); }),
} }));

import { AudioEmitter } from '@engine/audio/AudioEmitter';
import { AudioEmitterType } from '@core/enums/audio/AudioEmitterType';

// Node has no Web Audio; these nodes are none of its panners.
(globalThis as any).PannerNode ??= class {};

let sources: any[];
async function placed(over: Record<string, unknown>): Promise<any> {
  const node = () => ({ connect(){}, disconnect(){}, gain: { value: 1, setValueAtTime(v: number){ this.value = v; }, cancelScheduledValues(){} } });
  const e = new AudioEmitter({
    currentAmbientScale: 1,
    addEmitter(){},
    getSfxInput: node,
    audioCtx: {
      currentTime: 100, createGain: node, createPanner: node, decodeAudioData: async () => ({}),
      createBufferSource: () => { const s = { ...node(), start: jest.fn(), stop(){}, playbackRate: { value: 1 } }; sources.push(s); return s; },
    },
  } as any) as any;
  Object.assign(e, { type: AudioEmitterType.GLOBAL, sounds: ['a', 'b'] }, over);
  await e.load();
  return e;
}
const startedAfter = (i: number) => sources[i].start.mock.calls[0][0] - 100;

describe('placed sounds', () => {
  beforeEach(() => {
    sources = [];
    jest.spyOn(Math, 'random').mockReturnValue(0);
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => { jest.restoreAllMocks(); });

  it('wait their interval on entering the area, but play at once when a script starts them', async () => {
    const e = await placed({ interval: 5000, intervalVariation: 2000 });
    expect(startedAfter(0)).toBe(3);
    e.start();
    expect(startedAfter(1)).toBe(0);
    sources[1].onended();
    expect(startedAfter(2)).toBe(3);
  });

  it('have no pauses without an interval, whatever the variation', async () => {
    await placed({ interval: 0, intervalVariation: 2000 });
    sources[0].onended();
    expect(startedAfter(1)).toBe(0);
  });

  it('vary in volume within limits, loops not at all', async () => {
    expect((await placed({ volume: 20, volumeVariation: 60 })).getVolume()).toBe(0);
    expect((await placed({ volume: 127, volumeVariation: 27 })).getVolume()).toBeCloseTo(100 / 127);
    expect((await placed({ volume: 20, volumeVariation: 60, isLooping: true, sounds: ['a'] })).getVolume()).toBeCloseTo(20 / 127);
  });

  it('skip a file that is missing', async () => {
    const e = await placed({ sounds: ['missing', 'b'] });
    expect(e.sounds).toEqual(['b']);
    expect(sources[0].name).toBe('b');
    await placed({ sounds: ['missing'] });
    expect(sources).toHaveLength(1);
  });

  it('start again from the first sound', async () => {
    const e = await placed({});
    sources[0].onended();
    expect(sources[1].name).toBe('b');
    e.start();
    expect(sources[2].name).toBe('a');
  });
});
