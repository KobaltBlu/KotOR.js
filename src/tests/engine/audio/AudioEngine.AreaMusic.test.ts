/**
 * @jest-environment node
 *
 * Run: npx jest --config jest.audio-priority.config.js --coverage=false
 */
import { describe, expect, test, beforeEach, jest } from '@jest/globals';
import { SoundMode } from '@core/enums/audio/SoundMode';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    module: undefined as any,
    SWRuleSet: { getPriorityGroupById: (): undefined => undefined },
  },
}));

jest.mock('@engine/pathfinding/pathBlockageWeight', () => ({
  OBSTRUCTION_REUSE_AGE_MS: 0xaf,
  OBSTRUCTION_REUSE_DIST: 0.5,
  getPathBlockageWeight: () => 0,
  obstructionVolumeScale: (f: number) => 1 - f,
}));

jest.mock('@engine/audio/ReverbEngine', () => ({
  ReverbEngine: class {
    connectSource() {}
  },
}));

jest.mock('@engine/audio/AmbientAudioEmitter', () => ({
  AmbientAudioEmitter: class {
    dispose() {}
    setVolume() { return this; }
    setDestination() { return this; }
  },
}));

jest.mock('@engine/audio/AudioPriorityManager', () => ({
  AudioPriorityManager: class {
    clear() {}
  },
}));

jest.mock('@engine/audio/EAXPresets', () => ({
  EAXPresets: {},
}));


import { AudioEngine } from '@engine/audio/AudioEngine';

describe('AudioEngine streamingMusicForMovie bypass', () => {
  const channel = () => {
    let busScale = 1;
    const gainNode = { id: 'gain' };
    return {
      setBusScale: (s: number) => { busScale = s; },
      getBusScale: () => busScale,
      getGainNode: () => gainNode,
    };
  };

  const sfx = channel();
  const music = channel();
  const vo = channel();
  let dayDest: unknown;
  let nightDest: unknown;

  beforeEach(() => {
    (AudioEngine as any).sfxChannel = sfx;
    (AudioEngine as any).musicChannel = music;
    (AudioEngine as any).voChannel = vo;
    sfx.setBusScale(1);
    music.setBusScale(1);
    vo.setBusScale(1);
    dayDest = undefined;
    nightDest = undefined;
    (AudioEngine as any).engines = [{
      audioCtx: { destination: { kind: 'ctx-dest' } },
      areaMusicDayAudioEmitter: {
        streamingMusicForMovie: true,
        setDestination: (d: unknown) => { dayDest = d; },
      },
      areaMusicNightAudioEmitter: {
        streamingMusicForMovie: false,
        setDestination: (d: unknown) => { nightDest = d; },
      },
      ambientAudioDayEmitter: { setDestination() {} },
      ambientAudioNightEmitter: { setDestination() {} },
      emitters: [],
    }];
    AudioEngine.resetSoundModeState();
  });

  test('keepStreamingMusic routes flagged area music past muted Music bus', () => {
    AudioEngine.SetSoundMode(SoundMode.PAUSE_LOAD, 1);
    expect(music.getBusScale()).toBe(0);
    expect(dayDest).toEqual({ kind: 'ctx-dest' });
    expect(nightDest).toBe(music.getGainNode());
  });
});
