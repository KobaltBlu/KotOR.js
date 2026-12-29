/**
 * @jest-environment node
 *
 * Run: npx jest --config jest.audio-priority.config.js --coverage=false
 */
import { describe, expect, test, beforeEach, jest } from '@jest/globals';
import { SoundMode } from '@core/enums/audio/SoundMode';

const channel = () => {
  let busScale = 1;
  const gainNode = { id: Math.random() };
  return {
    setBusScale: (s: number) => { busScale = s; },
    getBusScale: () => busScale,
    getGainNode: () => gainNode,
  };
};

const sfx = channel();
const music = channel();
const vo = channel();

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    module: undefined as any,
    SWRuleSet: { getPriorityGroupById: (): undefined => undefined },
  },
}));

jest.mock('@engine/pathfinding/pathBlockageWeight', () => ({
  OBSTRUCTION_REUSE_AGE_MS: 250,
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
    setDestination(dest: unknown) {
      return this;
    }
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
import { AudioPriorityGroup } from '@core/enums/audio/AudioPriorityGroup';

describe('AudioEngine.SetSoundMode', () => {
  const held = new Map<string, boolean>();
  const emitter = (name: string, fields: object) => ({ ...fields, setHeld: (on: boolean) => { held.set(name, on); } });
  const heldNames = () => [...held].filter(([, on]) => on).map(([name]) => name).sort();

  beforeEach(() => {
    (AudioEngine as any).sfxChannel = sfx;
    (AudioEngine as any).musicChannel = music;
    (AudioEngine as any).voChannel = vo;
    sfx.setBusScale(1);
    music.setBusScale(1);
    vo.setBusScale(1);
    (AudioEngine as any).engines = [Object.assign(Object.create(AudioEngine.prototype), {
      ambientAudioDayEmitter: emitter('area ambience', { priorityGroupId: AudioPriorityGroup.LOOPING_AREAWIDE_AMBIENTS }),
      areaMusicDayAudioEmitter: emitter('music', { priorityGroupId: AudioPriorityGroup.MUSIC_STREAMS, streamingMusicForMovie: true }),
      battleStingerAudioEmitter: emitter('stinger', { priorityGroupId: AudioPriorityGroup.MUSIC_STINGERS }),
      emitters: [
        emitter('placed ambience', { priority: AudioPriorityGroup.LOOPING_AREAWIDE_AMBIENTS }),
        emitter('interface', { priority: AudioPriorityGroup.GUI }),
        emitter('blaster', { priority: AudioPriorityGroup.COMBAT }),
        emitter('dialogue', { priority: AudioPriorityGroup.NON_PLAYER_CHAT }),
        emitter('bark', { priority: AudioPriorityGroup.BARK_BUBBLES }),
      ],
    })];
    AudioEngine.resetSoundModeState();
    held.clear();
  });

  test('a menu holds everything but music and interface sounds, voices too', () => {
    AudioEngine.SetSoundMode(SoundMode.PAUSE_GUI, 0);
    expect(AudioEngine.GetSoundMode()).toBe(SoundMode.PAUSE_GUI);
    expect(heldNames()).toEqual(['area ambience', 'bark', 'blaster', 'dialogue', 'placed ambience']);
    expect([sfx, music, vo].map((bus) => bus.getBusScale())).toEqual([1, 1, 1]);
  });

  test('a combat pause leaves area ambience playing too', () => {
    AudioEngine.SetSoundMode(SoundMode.PAUSE, 0);
    expect(heldNames()).toEqual(['bark', 'blaster', 'dialogue']);
    AudioEngine.SetSoundMode(SoundMode.POP, 0);
    expect(heldNames()).toEqual([]);
  });

  test('a movie or a load holds everything', () => {
    AudioEngine.SetSoundMode(SoundMode.PAUSE_LOAD, 0);
    expect(held.size).toBe(8);
    expect(heldNames()).toHaveLength(8);
  });

  test('music marked to play through a movie is left playing', () => {
    AudioEngine.SetSoundMode(SoundMode.PAUSE_LOAD, 1);
    expect(held.get('music')).toBe(false);
    expect(heldNames()).toHaveLength(7);
  });

  test('duplicate mode 4 is a no-op (does not nest pause)', () => {
    AudioEngine.SetSoundMode(SoundMode.PAUSE_GUI, 0);
    AudioEngine.SetSoundMode(SoundMode.PAUSE_GUI, 0);
    expect(AudioEngine.GetSoundMode()).toBe(SoundMode.PAUSE_GUI);
    AudioEngine.SetSoundMode(SoundMode.POP, 0);
    expect(AudioEngine.GetSoundMode()).toBe(SoundMode.POP);
    expect(heldNames()).toEqual([]);
  });

  test('a movie over a menu goes back to what the menu holds', () => {
    AudioEngine.SetSoundMode(SoundMode.PAUSE_GUI, 0);
    AudioEngine.SetSoundMode(SoundMode.PAUSE_LOAD, 0);
    expect(held.get('music')).toBe(true);
    AudioEngine.SetSoundMode(SoundMode.POP, 0);
    expect(AudioEngine.GetSoundMode()).toBe(SoundMode.PAUSE_GUI);
    expect(held.get('music')).toBe(false);
    expect(held.get('blaster')).toBe(true);
    AudioEngine.SetSoundMode(SoundMode.POP, 0);
    expect(heldNames()).toEqual([]);
  });

  test('mode 1 MuteSound sets muted flag', () => {
    AudioEngine.SetSoundMode(SoundMode.MUTE, 0);
    expect(AudioEngine.soundMuted).toBe(true);
    expect(AudioEngine.GetSoundMode()).toBe(SoundMode.MUTE);
    AudioEngine.SetSoundMode(SoundMode.POP, 0);
    expect(AudioEngine.soundMuted).toBe(false);
    expect(AudioEngine.GetSoundMode()).toBe(SoundMode.POP);
  });

  test('clearSoundModeStack pops mute under load pause', () => {
    AudioEngine.SetSoundMode(SoundMode.MUTE, 0);
    AudioEngine.SetSoundMode(SoundMode.PAUSE_GUI, 0);
    expect(AudioEngine.GetSoundMode()).toBe(SoundMode.PAUSE_GUI);
    AudioEngine.clearSoundModeStack();
    expect(AudioEngine.GetSoundMode()).toBe(SoundMode.POP);
    expect(AudioEngine.soundMuted).toBe(false);
    expect(sfx.getBusScale()).toBe(1);
  });
});
