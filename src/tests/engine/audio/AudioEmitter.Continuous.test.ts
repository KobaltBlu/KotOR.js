/**
 * @jest-environment node
 *
 * Run: npx jest --config jest.audio-priority.config.js --coverage=false
 */
import { describe, expect, test, jest } from '@jest/globals';
import { TLKStringFlags } from '@core/enums/resource/TLKStringFlags';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    SWRuleSet: { getPriorityGroupById: (): undefined => undefined },
    module: undefined as any,
  },
}));

jest.mock('@engine/audio/AudioEngine', () => ({
  AudioEngine: class {
    audioCtx = {
      createGain: () => ({ gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {}, disconnect() {} }),
      createPanner: () => ({ positionX: { value: 0 }, positionY: { value: 0 }, positionZ: { value: 0 }, connect() {} }),
      currentTime: 0,
    };
    currentAmbientScale = 1;
    musicAmbientDuckScale = 1;
  },
}));

jest.mock('@engine/audio/AudioLoader', () => ({
  AudioLoader: { LoadSound: jest.fn() },
}));

jest.mock('@engine/pathfinding/pathBlockageWeight', () => ({
  OBSTRUCTION_REUSE_AGE_MS: 250,
  OBSTRUCTION_REUSE_DIST: 0.5,
  getPathBlockageWeight: () => 0,
  obstructionVolumeScale: (f: number) => 1 - f,
}));

import { AudioEmitter } from '@engine/audio/AudioEmitter';
import { TLKString } from '@core/resource/TLKString';

function bareEmitter(sounds: string[]): AudioEmitter {
  const emitter = Object.create(AudioEmitter.prototype) as AudioEmitter;
  emitter.sounds = sounds;
  emitter.soundIndex = 0;
  emitter.isContinuous = true;
  emitter.isRandom = false;
  return emitter;
}

describe('AudioEmitter Continuous sequencing', () => {
  test('Continuous=true wraps after last sound', () => {
    const emitter = bareEmitter(['a', 'b']);
    emitter.isContinuous = true;
    expect(emitter.advanceToNextSound()).toBe(true);
    expect(emitter.soundIndex).toBe(1);
    expect(emitter.advanceToNextSound()).toBe(true);
    expect(emitter.soundIndex).toBe(0);
  });

  test('Continuous=false stops after last sound', () => {
    const emitter = bareEmitter(['a', 'b']);
    emitter.isContinuous = false;
    expect(emitter.advanceToNextSound()).toBe(true);
    expect(emitter.soundIndex).toBe(1);
    expect(emitter.advanceToNextSound()).toBe(false);
    expect(emitter.soundIndex).toBe(1);
  });

  const round = (emitter: AudioEmitter) => [0, 1, 2].map(() => {
    const name = emitter.sounds[emitter.soundIndex];
    emitter.advanceToNextSound();
    return name;
  });

  test('Random plays the list in order first, then shuffled, each sound once a round', () => {
    const emitter = bareEmitter(['a', 'b', 'c']);
    emitter.isRandom = true;
    const random = jest.spyOn(Math, 'random').mockReturnValue(0);
    expect(round(emitter)).toEqual(['a', 'b', 'c']);
    const second = round(emitter);
    expect(second).not.toEqual(['a', 'b', 'c']);
    expect([...second].sort()).toEqual(['a', 'b', 'c']);
    random.mockRestore();
  });

  test('Random without Continuous plays its list once', () => {
    const emitter = bareEmitter(['a', 'b']);
    emitter.isRandom = true;
    emitter.isContinuous = false;
    expect([emitter.advanceToNextSound(), emitter.advanceToNextSound()]).toEqual([true, false]);
  });
});

describe('TLKString.getDisplaySoundLength', () => {
  test('reinterprets IEEE float bits as seconds', () => {
    const bits = 0x40200000; // 2.5f
    const tlk = new TLKString(
      TLKStringFlags.SNDLENGTH_PRESENT,
      '',
      0,
      0,
      0,
      0,
      bits,
      ''
    );
    expect(tlk.getDisplaySoundLength()).toBeCloseTo(2.5);
  });

  test('returns 0 when SNDLENGTH_PRESENT is clear', () => {
    const tlk = new TLKString(0, '', 0, 0, 0, 0, 0x40200000, '');
    expect(tlk.getDisplaySoundLength()).toBe(0);
  });
});
