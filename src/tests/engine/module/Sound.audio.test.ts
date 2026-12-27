/**
 * @jest-environment node
 *
 * Run: npx jest --config jest.audio-priority.config.js --coverage=false
 */
import { describe, expect, test, beforeEach, jest } from '@jest/globals';

const startFn = jest.fn();
const stopFn = jest.fn();
const loadFn = jest.fn(async () => {});
const destroyFn = jest.fn();
let lastEmitter: any;

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    SWRuleSet: {
      getPriorityGroupById: () => ({
        playbackvariance: 0,
        minvolumedist: 1,
        maxvolumedist: 10,
      }),
    },
  },
}));

jest.mock('@engine/audio/AudioEmitter', () => ({
  AudioEmitter: class {
    isActive = false;
    isLooping = false;
    isContinuous = true;
    isRandom = false;
    isRandomPosition = false;
    interval = 0;
    intervalVariation = 0;
    playbackRate = 1;
    playbackRateVariation = 0;
    fixedVariance = 1;
    volume = 127;
    volumeVariation = 0;
    sounds: string[] = [];
    position = { x: 0, y: 0, z: 0 };
    randomX = 0;
    randomY = 0;
    randomZ = 0;
    elevation = 0;
    name = '';
    type = 0;
    start = startFn;
    stop = stopFn;
    load = loadFn;
    destroy = destroyFn;
    setPriorityGroupId() {}
    setMinDistance() {}
    setMaxDistance() {}
    constructor() {
      lastEmitter = this;
    }
  },
}));

jest.mock('@engine/module/game-object/GameObject', () => ({
  GameObject: class {
    objectType = 0;
    template: unknown;
    commandable = 0;
    position = { x: 0, y: 0, z: 0 };
    constructor() {}
  },
}));

jest.mock('@engine/loaders', () => ({
  MDLLoader: {},
  ResourceLoader: {},
}));

jest.mock('@core/resource/GFFObject', () => ({ GFFObject: class {} }));
jest.mock('@core/resource/GFFField', () => ({ GFFField: class {} }));
jest.mock('@core/resource/GFFStruct', () => ({ GFFStruct: class {} }));
jest.mock('@core/resource/ResourceTypes', () => ({ ResourceTypes: {} }));

import { ModuleDayPhase } from '@core/enums/module/ModuleDayPhase';
import { Sound } from '@engine/module/Sound';

describe('Sound Continuous + Play active', () => {
  beforeEach(() => {
    startFn.mockClear();
    stopFn.mockClear();
    loadFn.mockClear();
    destroyFn.mockClear();
    lastEmitter = undefined;
  });

  test('one continuous sound without a pause or random position loops, but is not a streamed sound', async () => {
    const sound = Object.create(Sound.prototype) as Sound;
    sound.continuous = true;
    sound.soundResRefs = ['oneshot'];
    sound.randomPosition = false;
    sound.interval = 0;
    sound.looping = false;
    sound.active = true;
    sound.random = false;
    sound.positional = false;
    sound.priority = 0;
    sound.volume = 70;
    sound.volumeVariation = 0;
    sound.pitchVariation = 0;
    sound.fixedVariance = 1;
    sound.intervalVariation = 0;
    sound.minDistance = 0;
    sound.maxDistance = 0;
    sound.position = { x: 0, y: 0, z: 0 } as any;
    sound.randomRangeX = 0;
    sound.randomRangeY = 0;
    sound.elevation = 0;
    sound.tag = 'test';
    sound.audioEngine = {} as any;
    sound.audioEmitter = undefined;

    await sound.loadSound();

    // Saved as the area file has it, and not streamed as a looping sound is.
    expect(sound.looping).toBe(false);
    expect(lastEmitter.isStreamed).toBe(false);
    expect(lastEmitter.isLooping).toBe(true);
    expect(lastEmitter.isContinuous).toBe(true);
    expect(lastEmitter.sounds).toEqual(['oneshot']);
  });

  test('stop switches the sound off, so a time-of-day change leaves it silent', () => {
    const sound = Object.create(Sound.prototype) as Sound;
    sound.active = true;
    sound.audioEmitter = { isActive: true, start: startFn, stop: stopFn } as any;

    sound.stop();

    expect(sound.active).toBe(false);
    expect(sound.audioEmitter.isActive).toBe(false);
    expect(stopFn).toHaveBeenCalled();
  });

  test('fadeAndStop fades a streamed sound and stops any other at once', () => {
    for(const [looping, seconds] of [[true, 0.5], [false, 0]] as const){
      const sound = Object.create(Sound.prototype) as Sound;
      sound.looping = looping;
      sound.audioEmitter = { isActive: true, start: startFn, stop: stopFn } as any;
      sound.fadeAndStop(0.5);
      expect(stopFn).toHaveBeenLastCalledWith(seconds);
      expect(sound.active).toBe(false);
    }
  });

  test('a streamed sound keeps its own pitch, whatever a script sets', () => {
    const sound = Object.create(Sound.prototype) as Sound;
    sound.audioEmitter = { fixedVariance: 0, playbackRateVariation: 0 } as any;
    sound.looping = true;
    sound.setFixedVariance(1.5);
    expect([sound.fixedVariance, sound.audioEmitter.fixedVariance]).toEqual([1.5, 0]);
    sound.looping = false;
    sound.setFixedVariance(1.5);
    expect([sound.fixedVariance, sound.audioEmitter.fixedVariance]).toEqual([1.5, 1.5]);
  });

  test('a fixed pitch out of range is kept but not played with', () => {
    const { AudioEmitter } = jest.requireActual('@engine/audio/AudioEmitter') as any;
    const rate = (fixedVariance: number) =>
      AudioEmitter.prototype.getPlaybackRate.call({ fixedVariance, playbackRate: 1, playbackRateVariation: 0.25, getPitchVariation: (v: number) => v });
    expect([0, 0.4, 0.5, 1, 2, 3].map(rate)).toEqual([1.25, 1.25, 0.5, 1, 2, 1.25]);
    const sound = Object.create(Sound.prototype) as Sound;
    sound.setFixedVariance(3);
    expect(sound.fixedVariance).toBe(3);
  });

  test('a sound without a fixed pitch of its own plays at its recorded one', () => {
    const { AudioEmitter } = jest.requireActual('@engine/audio/AudioEmitter') as any;
    const sound = new Sound({} as any);
    expect(sound.fixedVariance).toBe(1);
    expect(AudioEmitter.prototype.getPlaybackRate.call({ fixedVariance: sound.fixedVariance, playbackRate: 1, playbackRateVariation: 0.3 })).toBe(1);
  });

  test('start reactivates after fadeAndStop', () => {
    const sound = Object.create(Sound.prototype) as Sound;
    sound.audioEmitter = {
      isActive: true,
      start: startFn,
      stop: stopFn,
    } as any;

    sound.fadeAndStop(0);
    expect(sound.active).toBe(false);
    expect(sound.audioEmitter.isActive).toBe(false);

    sound.start();
    expect(sound.active).toBe(true);
    expect(sound.audioEmitter.isActive).toBe(true);
    expect(startFn).toHaveBeenCalled();
  });

  test('a moved sound plays its starting height above the new place', async () => {
    const sound: any = new Sound(undefined as any, { } as any);
    sound.soundResRefs = [];
    sound.position = { x: 1, y: 2, z: 3 };
    await sound.loadSound();
    lastEmitter.setPosition = jest.fn();
    sound.setPosition(10, 20, 30);
    expect(lastEmitter.setPosition).toHaveBeenCalledWith(10, 20, 33);
    expect(sound.position).toEqual({ x: 10, y: 20, z: 30 });
  });

  test('playing a sound that is already heard leaves it alone', () => {
    const sound = Object.create(Sound.prototype) as any;
    sound.audioEmitter = { isActive: true, currentSound: {}, start: startFn, stop: stopFn };
    sound.start();
    expect(sound.active).toBe(true);
    expect(startFn).not.toHaveBeenCalled();
    sound.audioEmitter.currentSound = null;
    sound.start();
    expect(startFn).toHaveBeenCalledTimes(1);
  });

  test('a loop silenced by the hour stays silent until a script plays it', () => {
    const day = (isLooping: boolean) => {
      startFn.mockClear();
      const sound = Object.create(Sound.prototype) as any;
      Object.assign(sound, { active: true, times: 1, timeOfDayActive: false });
      sound.audioEmitter = { isActive: false, isLooping, start: startFn, stop: stopFn, getPriorityFadeTime: () => 0 };
      const heard = () => { sound.updateTimeOfDay(ModuleDayPhase.Day); return startFn.mock.calls.length; };
      const first = heard();
      sound.updateTimeOfDay(ModuleDayPhase.Night);
      const second = heard();
      sound.start();
      return [first, second, startFn.mock.calls.length];
    };
    expect(day(true)).toEqual([1, 1, 2]);
    expect(day(false)[1]).toBe(2);
  });
});
