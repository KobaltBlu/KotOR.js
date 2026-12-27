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

import { Sound } from '@engine/module/Sound';

describe('Sound Continuous + Play active', () => {
  beforeEach(() => {
    startFn.mockClear();
    stopFn.mockClear();
    loadFn.mockClear();
    destroyFn.mockClear();
    lastEmitter = undefined;
  });

  test('Continuous + 1 sound + Interval=0 + !RandomPosition plays in a loop, but is not a looping sound', async () => {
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
});
