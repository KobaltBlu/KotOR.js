/**
 * @jest-environment node
 *
 * What sounds do when there is no voice for them, creature sounds that follow
 * one another, and where streamed sounds are heard from.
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

import { AudioEmitter } from '@engine/audio/AudioEmitter';
import { AudioEngine } from '@engine/audio/AudioEngine';
import { AudioPriorityManager } from '@engine/audio/AudioPriorityManager';
import { AudioEmitterType } from '@core/enums/audio/AudioEmitterType';
import { SWPriorityGroup } from '@engine/rules/SWPriorityGroup';
import { GameState } from '@engine/runtime/GameState';

const AMBIENT = 5, STEPS = 20;
let engine: any;
let sources: any[];
const playing = () => sources.filter((s) => s.start.mock.calls.length && !s.stop.mock.calls.length).map((s) => s.name);

async function emitter(over: Record<string, unknown> = {}, group = AMBIENT): Promise<AudioEmitter> {
  const e = new AudioEmitter(engine);
  e.setPriorityGroupId(group);
  Object.assign(e, { type: AudioEmitterType.POSITIONAL }, over);
  await e.load();
  return e;
}

beforeEach(() => {
  sources = [];
  groups[AMBIENT] = SWPriorityGroup.From2DA({ __index: AMBIENT, priority: 5, volume: 127, maxplaying: 1, interrupt: 1, maxvolumedist: 10, minvolumedist: 30 });
  groups[STEPS] = SWPriorityGroup.From2DA({ __index: STEPS, priority: 20, volume: 127, maxplaying: 1, interrupt: 1, maxvolumedist: 10, minvolumedist: 30 });
  engine = {
    listenerPosition: { x: 0, y: 0, z: 0 }, listenerForward: { x: 0, y: 1, z: 0 }, listenerUp: { x: 0, y: 0, z: 1 },
    currentAmbientScale: 1,
    priorityManager: new AudioPriorityManager(),
    addEmitter(){}, removeEmitter(){}, getSfxInput: () => new FakeNode(),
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
});

describe('sounds without a voice', () => {
  it('a loop that was pushed out comes back when there is room, without pushing out the other', async () => {
    const first = await emitter({ isLooping: true, sounds: ['a'] });
    const second = await emitter({ isLooping: true, sounds: ['b'] });
    expect(playing()).toEqual(['b']);
    first.updateListenerRange();
    second.updateListenerRange();
    expect(playing()).toEqual(['b']);
    second.stop();
    first.updateListenerRange();
    expect(playing()).toEqual(['a']);
  });

  it('a waiting loop that is stopped stays silent', async () => {
    const first = await emitter({ isLooping: true, sounds: ['a'] });
    const second = await emitter({ isLooping: true, sounds: ['b'] });
    first.stop();
    second.stop();
    first.updateListenerRange();
    expect(playing()).toEqual([]);
  });

  it('a list goes on with its next sound once the one it lost would have ended', async () => {
    const list = await emitter({ sounds: ['a', 'b'] });
    const loop = await emitter({ isLooping: true, sounds: ['c'] });
    expect(playing()).toEqual(['c']);
    loop.stop();
    engine.audioCtx.currentTime = 3;
    list.updateListenerRange();
    expect(playing()).toEqual([]);
    engine.audioCtx.currentTime = 4;
    list.updateListenerRange();
    expect(playing()).toEqual(['b']);
  });

  it('a sound waiting out its pause holds no voice', async () => {
    const list = await emitter({ sounds: ['a'], interval: 5000 });
    expect(engine.priorityManager.getActiveVoiceCount()).toBe(0);
    engine.audioCtx.currentTime = 5;
    list.updateListenerRange();
    expect(engine.priorityManager.getActiveVoiceCount()).toBe(1);
  });

  it('a step plays out when the next one starts', async () => {
    const e = await emitter({}, STEPS);
    await e.playSoundFireAndForget('fs_1');
    await e.playSoundFireAndForget('fs_2');
    expect(playing()).toEqual(['fs_1', 'fs_2']);
  });
});

it('a creature sound cuts off the last one, whichever creature made it, and nothing else', async () => {
  groups[STEPS].maxplaying = 30;
  const one = await emitter({}, STEPS), other = await emitter({}, STEPS);
  await one.playSoundFireAndForget('c_rancor_hit1');
  await one.playSoundFireAndForget('cb_sh_sword1');
  await other.playSoundFireAndForget('n_guard_att1', true);
  await other.playSoundFireAndForget('c_kath_hit1');
  expect(playing()).toEqual(['cb_sh_sword1', 'n_guard_att1', 'c_kath_hit1']);
  // Of two asked for at once only the later one is heard.
  await Promise.all([one.playSoundFireAndForget('p_a'), other.playSoundFireAndForget('p_b')]);
  expect(playing()).toEqual(['cb_sh_sword1', 'n_guard_att1', 'p_b']);
});

describe('streamed sounds around the listener', () => {
  const heard = async (x: number, y: number) => {
    const e = await emitter({ isStreamed: true, isLooping: true, sounds: ['a'] });
    e.setPosition(x, y, 0);
    e.updateListenerRange();
    const node = e.mainNode as unknown as FakePanner;
    e.stop();
    const at = { x: node.positionX.value, y: node.positionY.value };
    return { angle: Math.atan2(at.x, at.y) * 180 / Math.PI, distance: Math.hypot(at.x, at.y), level: e.gainNode.gain.value };
  };

  it('are never in one ear only, and stay as far away', async () => {
    expect((await heard(8, 0)).angle).toBeCloseTo(81);
    expect((await heard(-8, 0)).angle).toBeCloseTo(-81);
    expect((await heard(-8, 0)).distance).toBeCloseTo(8);
    expect((await heard(0, 8)).angle).toBeCloseTo(0);
    // 30 degrees off is only 13% of the way to the side.
    expect((await heard(4, 4 * Math.sqrt(3))).angle).toBeCloseTo(90 * (1 - Math.sqrt(3) / 2));
  });

  it('are up to an eighth quieter behind', async () => {
    expect((await heard(0, 8)).level).toBeCloseTo(1);
    expect((await heard(0, -8)).level).toBeCloseTo((7 / 8) ** 0.6);
  });
});

describe('volume settings', () => {
  const channel = () => ({ gain: 0, setGain(v: number){ this.gain = v; }, getGain(){ return this.gain; } });

  it('a script\'s music volume becomes the level of later music', () => {
    const music = channel();
    Object.assign(AudioEngine, { musicChannel: music });
    groups[2] = SWPriorityGroup.From2DA({ __index: 2, volume: 64 });
    AudioEngine.SetScriptMusicVolume(1);
    expect([music.gain, groups[2].volume]).toEqual([1, 127]);
    AudioEngine.SetScriptMusicVolume(-1);
    expect([music.gain, groups[2].volume]).toEqual([0, 0]);
  });

  it('voices never go silent in TSL', () => {
    const voices = channel();
    Object.assign(AudioEngine, { voChannel: voices });
    AudioEngine.GAIN_VO = 0;
    expect(voices.gain).toBe(0);
    (GameState as any).GameKey = 'TSL';
    AudioEngine.GAIN_VO = 0;
    (GameState as any).GameKey = 'KOTOR';
    expect(voices.gain).toBe(0.01);
  });
});
