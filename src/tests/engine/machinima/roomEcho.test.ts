import { describe, expect, it, jest, beforeEach, afterEach } from '@jest/globals';
import { AudioEngine } from '@engine/audio/AudioEngine';
import { layEchoes } from '@engine/audio/echoLayers';
import { EAXPresets, ROOM_ECHO_TYPES } from '@engine/audio/EAXPresets';
import { MachinimaSoundPlayer } from '@engine/machinima/MachinimaSoundPlayer';
import { validateSequence, type MachinimaSequence } from '@engine/machinima/MachinimaSequence';
import { echoAt, echoSummary } from '@engine/machinima/roomEcho';

const preset = (type: number) => EAXPresets.PresetFromIndex(type) as any;
const film = (clips: any[], more: any = {}, above: any[] = []): MachinimaSequence => {
  const { sequence, errors } = validateSequence({
    version: 2, name: 'x', ...more,
    tracks: [
      { id: 'c', kind: 'camera', shots: [{ id: 's', length: 10, keys: [{ id: 'k', t: 0, pos: [0, 0, 0], look: { point: [1, 0, 0] } }] }] },
      { id: 'top', kind: 'sound', clips: above },
      { id: 'low', kind: 'sound', clips },
    ],
  });
  expect(errors).toEqual([]);
  return sequence!;
};
const clip = (echo: any, t = 2, length = 4, more: any = {}) => ({ id: `e${t}`, type: 'roomEcho', t, length, echo, ...more });

describe('room echo', () => {
  it('leaves the echo to the game when nothing sets it', () => {
    expect(echoAt(film([]), 3)).toEqual([]);
    expect(echoAt(film([clip({ type: 8 })]), 1)).toEqual([]);
    expect(echoAt(film([clip({ type: 8 })]), 7)).toEqual([]);
  });

  it('lays clips over the sequence\u2019s own, the top track last', () => {
    const s = film([clip({ type: 8 }, 2, 4, { fadeIn: 2 })], { echo: { type: 2, amount: 0.5 } }, [clip({ type: 'none' }, 2, 4)]);
    expect(echoAt(s, 1)).toEqual([{ type: 2, amount: 0.5, weight: 1 }]);
    const layers = echoAt(s, 3);
    expect(layers.map((l) => l.type)).toEqual([2, 8, 'none']);
    expect(layers[1].weight).toBeCloseTo(0.5, 1);
  });

  it('skips muted tracks', () => {
    const s = film([clip({ type: 8 })]);
    s.tracks[2].muted = true;
    expect(echoAt(s, 3)).toEqual([]);
  });

  it('says what is wrong with an echo', () => {
    const base = { version: 2, name: 'x', tracks: [] as any[] };
    expect(validateSequence({ ...base, echo: { type: 'cave' } }).errors.join()).toMatch(/echo\.type/);
    expect(validateSequence({ ...base, echo: { type: 1, amount: 3 } }).errors.join()).toMatch(/echo\.amount/);
    expect(validateSequence({ ...base, tracks: [{ kind: 'sound', clips: [{ type: 'roomEcho', t: 0, length: 1 }] }] }).errors.join()).toMatch(/echo must be/);
  });

  it('names itself on the timeline', () => {
    expect(echoSummary({ echo: { type: 'none' } })).toBe('none');
    expect(echoSummary({ echo: { type: 8, amount: 0.5 } }, () => 'Cave')).toBe('Cave 50%');
    expect(echoSummary({ echo: { type: 8, room: 'm01aa_02a' } })).toBe('m01aa_02a');
  });
});

describe('layEchoes', () => {
  it('is the game\u2019s own without layers', () => {
    expect(layEchoes(2, [])).toEqual({ preset: preset(2), level: 1 });
    expect(layEchoes(-1, [])).toEqual({ preset: null, level: 0 });
  });

  it('goes part of the way during a fade', () => {
    const { preset: mixed, level } = layEchoes(2, [{ type: 8, amount: 2, weight: 0.25 }]);
    expect(mixed!.decayTime).toBeCloseTo(preset(2).decayTime * 0.75 + preset(8).decayTime * 0.25);
    expect(level).toBeCloseTo(1.25);
  });

  it('fades to silence with the echo it had, and in from silence with the new one', () => {
    expect(layEchoes(2, [{ type: 'none', amount: 1, weight: 0.5 }])).toEqual({ preset: preset(2), level: 0.5 });
    expect(layEchoes(-1, [{ type: 8, amount: 1, weight: 0.5 }])).toEqual({ preset: preset(8), level: 0.5 });
  });

  it('gives the last echo a room can have the sound of the first, as the game does', () => {
    expect(preset(ROOM_ECHO_TYPES)).toEqual(preset(0));
    expect(preset(ROOM_ECHO_TYPES - 1)).not.toEqual(preset(0));
  });
});

describe('the engine\u2019s echo layers', () => {
  let engine: any;
  let reverb: any;
  beforeEach(() => {
    reverb = { loadPreset: jest.fn(), setParameters: jest.fn(), setWetLevel: jest.fn(), setEnabled: jest.fn() };
    engine = Object.create(AudioEngine.prototype);
    Object.assign(engine, { echoLayers: [], currentEnvironment: 2, desiredEnvironment: 2, reverbEnabled: true, reverbEngine: reverb });
  });
  afterEach(() => { AudioEngine.EAXLevel = 3; });

  it('keeps track of the room underneath, and gives its echo back', () => {
    engine.setEchoLayers([{ type: 8, amount: 1, weight: 1 }]);
    expect(reverb.setParameters).toHaveBeenLastCalledWith(preset(8), undefined);
    engine.setDesiredEnvironment(12);
    engine.applyDesiredEnvironment();
    expect(reverb.loadPreset).not.toHaveBeenCalled();
    expect(reverb.setParameters).toHaveBeenLastCalledWith(preset(8), undefined);
    engine.setEchoLayers();
    expect(reverb.loadPreset).toHaveBeenLastCalledWith(12, undefined);
    expect(reverb.setWetLevel).toHaveBeenLastCalledWith(1);
  });

  it('does nothing while the layers stay the same', () => {
    engine.setEchoLayers([{ type: 8, amount: 1, weight: 1 }]);
    engine.setEchoLayers([{ type: 8, amount: 1, weight: 1 }]);
    expect(reverb.setParameters).toHaveBeenCalledTimes(1);
    engine.setEchoLayers(); reverb.loadPreset.mockClear(); engine.setEchoLayers();
    expect(reverb.loadPreset).not.toHaveBeenCalled();
  });

  it('stays off when the sound options have it off', () => {
    AudioEngine.EAXLevel = 0;
    engine.reverbEnabled = false;
    engine.setEchoLayers([{ type: 8, amount: 1, weight: 1 }]);
    expect(reverb.setEnabled).not.toHaveBeenCalled();
    expect(engine.reverbEnabled).toBe(false);
  });
});

describe('the player', () => {
  it('sets the echo with no sound track clips, and gives it back at the end', () => {
    const engine = { audioCtx: { currentTime: 0 }, setEchoLayers: jest.fn(), setGameSoundLevels: jest.fn() };
    const spy = jest.spyOn(AudioEngine, 'GetAudioEngine').mockReturnValue(engine as any);
    const player = new MachinimaSoundPlayer();
    player.play(film([], { echo: { type: 5 } }), 0, false);
    expect(engine.setEchoLayers).toHaveBeenLastCalledWith([{ type: 5, amount: 1, weight: 1 }]);
    player.stop();
    expect(engine.setEchoLayers).toHaveBeenLastCalledWith();
    engine.setEchoLayers.mockClear();
    player.play(film([]), 0, false);
    player.stop();
    expect(engine.setEchoLayers).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
