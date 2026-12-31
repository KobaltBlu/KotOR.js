/**
 * @jest-environment node
 *
 * Which volume setting a sound follows, how loud it is and how its pitch varies.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    GameKey: 'KOTOR',
    SWRuleSet: { getPriorityGroupById: (id: number) => ({ volume: 127, playbackvariance: id === 15 || id === 16 ? 0.3 : 0 }) },
    module: undefined as unknown,
  },
}));
jest.mock('@engine/audio/AudioLoader', () => ({ AudioLoader: { LoadSound: jest.fn(async () => new Uint8Array(1)), LoadStreamSound: jest.fn(async () => new Uint8Array(1)), LoadStreamWave: jest.fn(async () => new Uint8Array(1)) } }));

class FakeNode {
  outputs: unknown[] = [];
  connect(to: unknown){ this.outputs.push(to); }
  disconnect(){ this.outputs.length = 0; }
}
class FakePanner extends FakeNode { positionX = { value: 0 }; positionY = { value: 0 }; positionZ = { value: 0 }; }
class FakeSource extends FakeNode { playbackRate = { value: 1 }; start(){} stop(){} }
(globalThis as unknown as { PannerNode: unknown }).PannerNode = FakePanner;

import { AudioEngine } from '@engine/audio/AudioEngine';
import { AudioEmitter } from '@engine/audio/AudioEmitter';
import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { AudioEmitterType } from '@core/enums/audio/AudioEmitterType';
import { AudioPriorityGroup as Group } from '@core/enums/audio/AudioPriorityGroup';

const bus = (name: string) => { const node = { name }; return { getGainNode: () => node }; };
const engine: any = {
  listenerPosition: { x: 0, y: 0, z: 0 },
  currentAmbientScale: 1,
  isHeld: () => false,
  emitters: [],
  addEmitter(e: unknown){ this.emitters.push(e); },
  removeEmitter(){},
  audioCtx: {
    currentTime: 0,
    createGain: () => Object.assign(new FakeNode(), { gain: { value: 1, cancelScheduledValues(){}, setValueAtTime(){} } }),
    createPanner: () => new FakePanner(),
    createBufferSource: () => new FakeSource(),
    decodeAudioData: async () => ({}),
  },
};
function emitter(group: Group, type = AudioEmitterType.GLOBAL): AudioEmitter {
  const e = new AudioEmitter(engine);
  e.type = type;
  e.setPriorityGroupId(group);
  e.setMaxDistance(30);
  e.load();
  return e;
}
const output = (e: AudioEmitter) => ((e.gainNode as unknown as FakeNode).outputs[0] as { name: string }).name;

describe('sound levels and pitch', () => {
  beforeEach(() => {
    Object.assign(AudioEngine, { sfxChannel: bus('effects'), voChannel: bus('voice'), musicChannel: bus('music') });
    AudioEngine.Bias2D3D = 1;
    engine.currentAmbientScale = 1;
    (GameState as any).GameKey = GameEngineType.KOTOR;
  });
  afterEach(() => { jest.restoreAllMocks(); AudioEngine.Bias2D3D = 1; });

  it('sends each group to the volume setting it follows', () => {
    const voices = [Group.PLAYER_CHAT, Group.NON_PLAYER_CHAT, Group.LARGE_CREATURE_VOCALIZATIONS, Group.MEDIUM_AND_SMALL_CREATURE_VOCALIZATIONS, Group.BARK_BUBBLES];
    expect(voices.map((g) => output(emitter(g)))).toEqual(voices.map(() => 'voice'));
    expect(output(emitter(Group.MUSIC_STINGERS))).toBe('music');
    expect(output(emitter(Group.COMBAT))).toBe('effects');
  });

  it('plays a creature voice line beside its weapon sounds, without changing their group', async () => {
    const e = emitter(Group.COMBAT, AudioEmitterType.POSITIONAL);
    const line: any = await e.playVoiceLine('p_bastila_atk1', Group.LARGE_CREATURE_VOCALIZATIONS);
    const voice = engine.emitters[engine.emitters.length - 1] as AudioEmitter;
    expect(line).toBeTruthy();
    expect(e.priority).toBe(Group.COMBAT);
    expect([output(e), output(voice)]).toEqual(['effects', 'voice']);
    e.setPosition(1, 2, 3);
    expect(voice.position).toEqual({ x: 1, y: 2, z: 3 });
    e.destroy();
    expect(voice.isDestroyed).toBe(true);
  });

  it('cuts off a creature\'s last line with the next, and leaves everything else playing', async () => {
    const e = emitter(Group.COMBAT, AudioEmitterType.POSITIONAL), other = emitter(Group.COMBAT, AudioEmitterType.POSITIONAL);
    const stopped = (sound: any) => { const spy = jest.spyOn(sound, 'stop'); return () => spy.mock.calls.length > 0; };
    const swing = stopped(await e.playSoundFireAndForget('cb_sw_swing1'));
    const theirs = stopped(await other.playVoiceLine('p_carth_atk1', Group.NON_PLAYER_CHAT));
    const speech = stopped(await e.playSpeech('n_speech', Group.NON_PLAYER_CHAT));
    const first = stopped(await e.playVoiceLine('p_bastila_atk1', Group.NON_PLAYER_CHAT));
    // The second is still loading when the third is asked for.
    const [second, third] = await Promise.all([
      e.playVoiceLine('p_bastila_atk2', Group.NON_PLAYER_CHAT), e.playVoiceLine('p_bastila_pain', Group.NON_PLAYER_CHAT),
    ]);
    expect(first()).toBe(true);
    expect([!!second, !!third]).toEqual([false, true]);
    expect([swing(), theirs(), speech()]).toEqual([false, false, false]);
  });

  it('raises a single sound by up to its variation or lowers it by up to half, and leaves voices alone', async () => {
    const e = emitter(Group.COMBAT);
    const random = jest.spyOn(Math, 'random');
    random.mockReturnValue(0.4999);
    expect((await e.playSoundFireAndForget('cb_sh_blaster1')).playbackRate.value).toBeCloseTo(1.15, 3);
    random.mockReturnValue(0.9999);
    expect((await e.playSoundFireAndForget('cb_sh_blaster1')).playbackRate.value).toBeCloseTo(0.85, 3);
    expect((await e.playSoundFireAndForget('n_guard_att1', true)).playbackRate.value).toBe(1);
  });

  it('turns down only area ambience and flat single sounds with the ambient level', () => {
    engine.currentAmbientScale = 0.5;
    expect(emitter(Group.LOOPING_AREAWIDE_AMBIENTS).getVolume()).toBe(0.5);
    expect(emitter(Group.SINGLE_SHOT_GLOBAL).getVolume()).toBe(0.5);
    expect(emitter(Group.SINGLE_SHOT_GLOBAL, AudioEmitterType.POSITIONAL).getVolume()).toBe(1);
    expect(emitter(Group.COMBAT).getVolume()).toBe(1);
  });

  it('weighs flat sounds against sounds in the world by the 2D3D Bias', () => {
    const flat = emitter(Group.GUI), world = emitter(Group.COMBAT, AudioEmitterType.POSITIONAL), stream = emitter(Group.DEFAULT);
    stream.isStreamed = true;
    const levels = () => [flat, world, stream].map((e) => e.getVolume());
    AudioEngine.SetBias2D3D(1.5);
    expect(levels()).toEqual([0.5, 1, 1]);
    (GameState as any).GameKey = GameEngineType.TSL;
    expect(levels()).toEqual([1, 1, 1]);
    AudioEngine.SetBias2D3D(0);
    expect(levels()).toEqual([1, Math.pow(0.1, 0.6), 1]);
    AudioEngine.SetBias2D3D(NaN);
    expect(AudioEngine.Bias2D3D).toBe(1);
  });
});
