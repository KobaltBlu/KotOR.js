/**
 * @jest-environment node
 *
 * A sound played once at a point in the area leaves nothing behind, however it stops.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const groups: Record<number, any> = {};
jest.mock('@engine/runtime/GameState', () => ({
  GameState: { GameKey: 'KOTOR', SWRuleSet: { getPriorityGroupById: (id: number) => groups[id] }, module: undefined as unknown },
}));
jest.mock('@engine/audio/AudioLoader', () => ({ AudioLoader: { LoadSound: jest.fn(async () => new Uint8Array(1)), LoadStreamSound: jest.fn(async () => new Uint8Array(1)) } }));

class FakeNode {
  gain = { value: 1, cancelScheduledValues(){}, setValueAtTime(v: number){ this.value = v; } };
  connect(){}
  disconnect(){}
}
class FakePanner extends FakeNode { positionX = { value: 0 }; positionY = { value: 0 }; positionZ = { value: 0 }; }
(globalThis as unknown as { PannerNode: unknown }).PannerNode = FakePanner;

import { AudioEngine } from '@engine/audio/AudioEngine';
import { AudioPriorityManager } from '@engine/audio/AudioPriorityManager';
import { playSoundAt } from '@engine/audio/playSoundAt';
import { SWPriorityGroup } from '@engine/rules/SWPriorityGroup';
import { Vector3 } from '@math';

const GROUP = 5;
const URGENT = 6;
let engine: any;
let sources: any[];
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const play = (group = GROUP) => playSoundAt('gren_metal', new Vector3(1, 0, 0), group as any);

beforeEach(() => {
  sources = [];
  const group = (priority: number) => SWPriorityGroup.From2DA({ __index: GROUP, priority, volume: 127, maxplaying: 8, interrupt: 1, maxvolumedist: 10, minvolumedist: 30 });
  groups[GROUP] = group(20);
  groups[URGENT] = group(1);
  engine = {
    emitters: [] as any[],
    listenerPosition: { x: 0, y: 0, z: 0 }, listenerForward: { x: 0, y: 1, z: 0 }, listenerUp: { x: 0, y: 0, z: 1 },
    currentAmbientScale: 1,
    priorityManager: new AudioPriorityManager(),
    addEmitter(e: any){ if(!this.emitters.includes(e)) this.emitters.push(e); },
    removeEmitter: AudioEngine.prototype.removeEmitter,
    getSfxInput: () => new FakeNode(),
    audioCtx: {
      currentTime: 0, createGain: () => new FakeNode(), createPanner: () => new FakePanner(),
      decodeAudioData: async () => ({ duration: 4 }),
      createBufferSource: () => {
        const s: any = Object.assign(new FakeNode(), { playbackRate: { value: 1 }, start: jest.fn(), stop: jest.fn() });
        sources.push(s);
        return s;
      },
    },
  };
  jest.spyOn(AudioEngine, 'GetAudioEngine').mockReturnValue(engine);
});

describe('playSoundAt', () => {
  it('keeps its emitter while the sound plays and removes it at the end', async () => {
    await play();
    await settle();
    expect(sources[0].start).toHaveBeenCalled();
    expect(engine.emitters).toHaveLength(1);
    sources[0].onended({ target: sources[0] });
    await settle();
    expect(engine.emitters).toHaveLength(0);
  });

  it('removes its emitter when a more important sound takes its voice', async () => {
    engine.priorityManager.maxGlobalVoices = 2;
    await play();
    await play(URGENT);
    await settle();
    expect(sources[0].stop).toHaveBeenCalled();
    expect(sources[1].stop).not.toHaveBeenCalled();
    expect(engine.emitters).toHaveLength(1);
    expect(engine.priorityManager.getActiveVoiceCount()).toBe(1);
  });

  it('removes its emitter when the listener walks out of earshot', async () => {
    await play();
    engine.listenerPosition.x = 500;
    engine.emitters[0].updateListenerRange();
    // Not while the engine is still going through its emitters.
    expect(engine.emitters).toHaveLength(1);
    await settle();
    expect(sources[0].stop).toHaveBeenCalled();
    expect(engine.emitters).toHaveLength(0);
    expect(engine.priorityManager.getActiveVoiceCount()).toBe(0);
  });
});
