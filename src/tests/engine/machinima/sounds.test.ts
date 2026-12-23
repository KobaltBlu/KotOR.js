import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { gameSoundAt, gameSoundSummary, soundNames, soundsFrom, type SoundCue } from '@engine/machinima/sounds';
import { findSounds, soundKind, soundPeaks } from '@engine/machinima/soundLibrary';
import { MachinimaSoundPlayer } from '@engine/machinima/MachinimaSoundPlayer';
import * as library from '@engine/machinima/soundLibrary';
import { AudioEngine } from '@engine/audio/AudioEngine';
import { clipSummary, setClipLength, trimClipStart } from '@engine/machinima/clips';
import { addActor, addLayerTrack, trackLabel } from '@engine/machinima/tracks';
import { validateSequence } from '@engine/machinima/MachinimaSequence';
import { copyItems, noItems, pasteItems } from '@engine/machinima/sequenceItems';
import { setShotLength } from '@engine/machinima/sequenceShots';
import { clipsOf, key, make, shot, shotsOf, times, trackOf } from './fixtures';

const FILE = 60;
const film = (sound: any[], extra = {}) => make({ shots: [shot(4, [key(0)]), shot(6, [key(0)])], sound, ...extra });
const music = (extra = {}) => ({ type: 'sound', t: 2, length: 5, sound: 'mus_a', ...extra });
/** The loudness a cue has at a time from now. */
const loudness = (cue: SoundCue, at: number): number => {
  const next = cue.gain.findIndex((p) => p.at >= at);
  if (next < 0) return cue.gain[cue.gain.length - 1].value;
  if (next === 0) return at < cue.gain[0].at ? 0 : cue.gain[0].value;
  const [a, b] = [cue.gain[next - 1], cue.gain[next]];
  return b.at === a.at ? b.value : a.value + ((b.value - a.value) * (at - a.at)) / (b.at - a.at);
};
const cuesOf = (sound: any[], t = 0, end?: number) => soundsFrom(film(sound), t, (name) => (name === 'gone' ? undefined : FILE), end);

describe('soundsFrom', () => {
  it('starts a sound when its clip does, from where in the file it says', () => {
    const [cue] = cuesOf([music({ from: 12, volume: 0.5 })]);
    expect(cue).toMatchObject({ at: 2, offset: 12, until: 7, loop: false });
    expect(loudness(cue, 4)).toBeCloseTo(0.5);
  });

  it('picks a sound up part-way when it starts in the middle of it', () => {
    const [cue] = cuesOf([music({ from: 12 })], 4.5);
    expect(cue).toMatchObject({ at: 0, offset: 14.5, until: 2.5 });
    expect(loudness(cue, 1)).toBe(1);
  });

  it('eases a sound in and out, also when it starts in the middle of a fade', () => {
    const [cue] = cuesOf([music({ fadeIn: 2, fadeOut: 1 })]);
    expect(loudness(cue, 2)).toBe(0);
    expect(loudness(cue, 3)).toBeCloseTo(0.5, 2);
    expect(loudness(cue, 5)).toBe(1);
    expect(loudness(cue, 6.5)).toBeCloseTo(0.5, 2);
    expect(loudness(cue, 7)).toBe(0);
    const [late] = cuesOf([music({ fadeIn: 2 })], 3);
    expect(loudness(late, 0.02)).toBeCloseTo(0.51, 1);
    expect(loudness(late, 1)).toBeCloseTo(1);
  });

  it('comes in and goes without a click when it is cut', () => {
    const [cue] = cuesOf([music({ from: 1 })]);
    expect(loudness(cue, 2)).toBe(0);
    expect(loudness(cue, 2.01)).toBe(1);
    expect(loudness(cue, 6.99)).toBe(1);
    expect(loudness(cue, 7)).toBe(0);
    // One from its first sample keeps its attack.
    expect(loudness(cuesOf([music()])[0], 2)).toBe(1);
  });

  it('carries on past the last shot when it lasts to the end, unless it fades out', () => {
    expect(cuesOf([music({ length: 8 })])[0].until).toBeUndefined();
    const [faded] = cuesOf([music({ length: 8, fadeOut: 1 })]);
    expect(faded.until).toBe(10);
    expect(loudness(faded, 10)).toBe(0);
  });

  it('leaves out what is over, what comes after the out point, what is muted and what there is no file of', () => {
    expect(cuesOf([music()], 7)).toEqual([]);
    expect(cuesOf([music({ t: 3 }), music({ t: 5 })], 0, 5).map((c) => c.at)).toEqual([3]);
    expect(cuesOf([music({ from: FILE + 1 })])).toEqual([]);
    expect(cuesOf([music({ sound: 'gone' }), music()])).toHaveLength(1);
    const muted = film([music()]);
    trackOf(muted, 'sound').muted = true;
    expect(soundsFrom(muted, 0, () => FILE)).toEqual([]);
    expect(soundNames(muted)).toEqual([]);
  });

  it('wraps a loop, and lets a file that ends first run out', () => {
    const short = (extra: object, t: number) => soundsFrom(film([music(extra)]), t, () => 1.5);
    expect(short({ loop: true }, 6)[0]).toMatchObject({ offset: 1, loop: true });
    expect(short({}, 3)[0].offset).toBe(1);
    expect(short({}, 4)).toEqual([]);
  });
});

describe('gameSoundAt', () => {
  it('turns down what a clip names, eases it, and leaves the rest', () => {
    const s = film([{ type: 'gameSound', t: 2, length: 4, music: 0, voices: 0.5, fadeIn: 1, fadeOut: 1 }]);
    expect(gameSoundAt(s, 1)).toEqual({ music: 1, ambience: 1, effects: 1, voices: 1 });
    expect(gameSoundAt(s, 2.5)).toEqual({ music: 0.5, ambience: 1, effects: 1, voices: 0.75 });
    expect(gameSoundAt(s, 4)).toEqual({ music: 0, ambience: 1, effects: 1, voices: 0.5 });
    expect(gameSoundAt(s, 7).music).toBe(1);
  });

  it('stays down for what is held after the last shot', () => {
    expect(gameSoundAt(film([{ type: 'gameSound', t: 0, length: 10, music: 0 }]), 10).music).toBe(0);
  });
});

describe('sound clips', () => {
  it('keep playing the same part of the file when their start is trimmed, and never start before it', () => {
    const s = film([music({ from: 1 })]);
    const [clip] = clipsOf(s) as any[];
    trimClipStart(clip, 3);
    expect(clip).toMatchObject({ t: 3, length: 4, from: 2 });
    trimClipStart(clip, 0);
    expect(clip).toMatchObject({ t: 1, length: 6 });
    expect(clip.from).toBeUndefined();
    setClipLength(clip, 2);
    expect(clip.length).toBe(2);
  });

  it('stay where they are when shots change', () => {
    const s = film([music()], { actors: { pc: [{ type: 'anim', t: 5, anim: 1 }] } });
    setShotLength(s, shotsOf(s)[0].id, 6);
    expect(times(s)).toEqual([['anim', 7], ['sound', 2, 7]]);
  });

  it('are named by their sound, and by what they turn down', () => {
    expect(clipSummary(music() as any)).toBe('mus_a');
    expect(gameSoundSummary({ music: 0 })).toBe('music off');
    expect(gameSoundSummary({ music: 0.5, ambience: 0.5, effects: 0.5, voices: 0.5 })).toBe('all 50%');
    expect(gameSoundSummary({ music: 0, voices: 0.3 })).toBe('music off, voices 30%');
    expect(gameSoundSummary({})).toBe('as it is');
  });

  it('are refused with settings that make no sense, or on another kind of track', () => {
    const problems = (clip: object, kind = 'sound') => validateSequence({ version: 2, name: 'x', tracks: [{ kind, clips: [clip] }] }).errors.join(' ');
    expect(problems(music({ sound: ' ' }))).toMatch(/sound must be the name/);
    expect(problems(music({ volume: 3 }))).toMatch(/volume/);
    expect(problems(music({ from: -1 }))).toMatch(/from/);
    expect(problems(music({ loop: false }))).toMatch(/loop/);
    expect(problems({ type: 'gameSound', t: 0, length: 1, music: 2 })).toMatch(/music must be from 0 to 1/);
    expect(problems(music(), 'overlay')).toMatch(/type must be one of/);
  });

  it('paste into a sequence with no sound track, on one that keeps its times', () => {
    const from = film([music()]);
    const to = make({ shots: [shot(10, [key(0)])] });
    pasteItems(to, copyItems(from, { ...noItems(), clips: [clipsOf(from)[0].id] }), 1);
    expect(trackOf(to, 'sound')).toMatchObject({ follow: false });
    expect(times(to)).toEqual([['sound', 1, 6]]);
  });
});

it('puts sound tracks at the bottom, under the actors, numbered downward', () => {
  const s = make({ shots: [shot(1, [key(0)])] });
  const first = addLayerTrack(s, 'sound');
  addActor(s, 'pc');
  const second = addLayerTrack(s, 'sound');
  expect(s.tracks.map((t) => t.kind)).toEqual(['camera', 'actor', 'sound', 'sound']);
  expect([first, second].map((t) => trackLabel(s, t))).toEqual(['Sound 1', 'Sound 2']);
});

describe('the sound list', () => {
  it('sorts files by their folder', () => {
    expect(soundKind('mus_area', 'streammusic/mus_area.wav')).toBe('music');
    expect(soundKind('al_wind', 'streammusic/al_wind.wav')).toBe('effects');
    expect(soundKind('bed_ship', 'streammusic/bed_ship.wav')).toBe('effects');
    expect(soundKind('n1', 'StreamVoice\\001\\n1.wav')).toBe('voices');
    expect(soundKind('cs_door')).toBe('effects');
  });

  it('finds a sound by its name or by what is said', () => {
    const all = [{ name: 'n1', kind: 'voices' as const, about: 'May the Force be with you' }, { name: 'force', kind: 'effects' as const }];
    expect(findSounds(all, 'voices', 'FORCE with').map((s) => s.name)).toEqual(['n1']);
    expect(findSounds(all, 'voices', 'dark')).toEqual([]);
  });

  it('measures the loudest sample of each stretch', () => {
    const data = new Float32Array(200);
    data[150] = -0.5;
    expect([...soundPeaks({ numberOfChannels: 1, length: 200, sampleRate: 5000, getChannelData: () => data as any })]).toEqual([0, 0.5]);
  });
});

describe('MachinimaSoundPlayer', () => {
  const param = () => ({ value: 1, setValueAtTime: jest.fn(), linearRampToValueAtTime: jest.fn(), cancelScheduledValues: jest.fn(), setTargetAtTime: jest.fn() });
  const context = () => {
    const sources: any[] = [];
    const ctx: any = { currentTime: 100, sources };
    ctx.createGain = () => ({ context: ctx, gain: param(), connect: (to: any) => to, disconnect: jest.fn() });
    ctx.createBufferSource = () => { const s = { start: jest.fn(), stop: jest.fn(), connect: (to: any) => to }; sources.push(s); return s; };
    return ctx;
  };
  let ctx: any;
  let engine: any;
  beforeEach(() => {
    ctx = context();
    engine = { audioCtx: ctx, setGameSoundLevels: jest.fn() };
    jest.spyOn(AudioEngine, 'GetAudioEngine').mockReturnValue(engine);
    jest.spyOn(library, 'soundBuffer').mockReturnValue({ duration: FILE } as any);
    (AudioEngine as any).addedChannel = { getGainNode: () => ({}) };
  });
  afterEach(() => { jest.restoreAllMocks(); });

  it('starts once and leaves the sound alone while it keeps up with the picture', () => {
    const player = new MachinimaSoundPlayer();
    const s = film([music({ from: 3 })]);
    player.play(s, 0, false);
    ctx.currentTime = 101;
    player.play(s, 1.03, false);
    expect(ctx.sources).toHaveLength(1);
    expect(ctx.sources[0].start).toHaveBeenCalledWith(102, 3);
    expect(ctx.sources[0].stop).toHaveBeenCalledWith(107);
  });

  it('starts over from the picture when that fell behind, but not while it is held at the end', () => {
    const player = new MachinimaSoundPlayer();
    const s = film([music({ length: 8 })]);
    player.play(s, 3, false);
    ctx.currentTime = 102;
    player.play(s, 3.25, false);
    expect(ctx.sources).toHaveLength(2);
    expect(ctx.sources[1].start).toHaveBeenCalledWith(102, 1.25);
    ctx.currentTime = 110;
    player.play(s, 10, true);
    expect(ctx.sources).toHaveLength(2);
  });

  it('moves along when the sound goes to another context', () => {
    const player = new MachinimaSoundPlayer();
    const s = film([music()]);
    player.play(s, 0, false);
    engine.audioCtx = context();
    player.play(s, 0.1, false);
    expect(engine.audioCtx.sources).toHaveLength(1);
  });

  it('gives the game its sound back when it stops', () => {
    const player = new MachinimaSoundPlayer();
    player.play(film([{ type: 'gameSound', t: 0, length: 10, music: 0 }]), 1, false);
    expect(engine.setGameSoundLevels).toHaveBeenLastCalledWith({ music: 0, ambience: 1, effects: 1, voices: 1 });
    player.stop();
    expect(engine.setGameSoundLevels).toHaveBeenLastCalledWith();
  });

  it('never touches the sound for a sequence with none', () => {
    new MachinimaSoundPlayer().play(make({ shots: [shot(1, [key(0)])] }), 0, false);
    expect(AudioEngine.GetAudioEngine).not.toHaveBeenCalled();
  });
});
