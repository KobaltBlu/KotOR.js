import { addVolumePoint, dipUnderVoices, moveVolumePoint, removeVolumePoint, volumeAt } from '@engine/machinima/volumeLine';
import { soundsFrom } from '@engine/machinima/sounds';
import { splitClip, canSplitClip } from '@engine/machinima/sequenceItems';
import { trimClipStart } from '@engine/machinima/clips';
import { validateSequence, type MachinimaSequence, type SoundClip } from '@engine/machinima/MachinimaSequence';

const clip = (extra: Partial<SoundClip> = {}): SoundClip => ({ id: 'm', type: 'sound', t: 2, length: 10, sound: 'music.mp3', ...extra });
const film = (...sounds: SoundClip[]): MachinimaSequence => ({
  version: 2, name: 'x',
  tracks: [
    { id: 'c', kind: 'camera', shots: [{ id: 's', length: 20, keys: [{ id: 'k', t: 0, pos: [0, 0, 0], look: { point: [1, 0, 0] } }] }] },
    { id: 'a', kind: 'sound', clips: sounds },
  ],
} as unknown as MachinimaSequence);
const voice = (t: number, length: number, extra: Partial<SoundClip> = {}): SoundClip => ({ id: `v${t}`, type: 'sound', t, length, sound: 'line', ...extra });
const options = { isVoice: (c: SoundClip) => c.sound === 'line', durationOf: () => 60 };
const loudAt = (sequence: MachinimaSequence, id: string, t: number): number => {
  const cue = soundsFrom(sequence, 0, () => 60).find((c) => c.clip.id === id)!;
  const next = cue.gain.findIndex((p) => p.at >= t);
  const [a, b] = [cue.gain[next - 1] ?? cue.gain[next], cue.gain[next]];
  return a === b || a.at === b.at ? b.value : a.value + ((b.value - a.value) * (t - a.at)) / (b.at - a.at);
};

describe('volume points', () => {
  it('goes in a straight line between points, and is level outside them', () => {
    const points = [{ at: 2, level: 1 }, { at: 4, level: 0 }];
    expect([0, 2, 3, 4, 9].map((at) => volumeAt(points, at))).toEqual([1, 1, 0.5, 0, 0]);
    expect(volumeAt(undefined, 3)).toBe(1);
  });

  it('adds a point on the line, keeps them in order and drops the list with the last one', () => {
    const c = clip({ points: [{ at: 0, level: 1 }, { at: 10, level: 0 }] });
    expect(addVolumePoint(c, 5)).toBe(1);
    expect(c.points![1]).toEqual({ at: 5, level: 0.5 });
    moveVolumePoint(c, 1, 50, 2);
    expect(c.points![1]).toEqual({ at: 9.99, level: 1 });
    for (let i = 0; i < 3; i++) removeVolumePoint(c, 0);
    expect(c.points).toBeUndefined();
  });

  it('is played, times the volume of the clip', () => {
    const film1 = film(clip({ from: 5, volume: 0.5, points: [{ at: 7, level: 1 }, { at: 9, level: 0 }] }));
    expect(loudAt(film1, 'm', 4)).toBeCloseTo(0.5);
    expect(loudAt(film1, 'm', 5)).toBeCloseTo(0.25);
    expect(loudAt(film1, 'm', 7)).toBeCloseTo(0);
  });

  it('stays on the same moment when the clip is trimmed', () => {
    const c = clip({ points: [{ at: 4, level: 1 }, { at: 5, level: 0 }] });
    const before = loudAt(film(c), 'm', 6.5);
    trimClipStart(c, 5);
    expect(before).toBeCloseTo(0.5);
    expect(loudAt(film(c), 'm', 6.5)).toBeCloseTo(0.5);
  });

  it('refuses points out of order or out of range', () => {
    const problems = (points: unknown) => validateSequence(film(clip({ points } as Partial<SoundClip>))).errors.filter((p) => p.includes('points'));
    expect(problems([{ at: 1, level: 1 }, { at: 2, level: 0 }])).toEqual([]);
    expect(problems([{ at: 2, level: 1 }, { at: 1, level: 0 }])).toHaveLength(1);
    expect(problems([{ at: -1, level: 3 }])).toHaveLength(2);
    expect(problems('loud')).toHaveLength(1);
  });
});

describe('dipUnderVoices', () => {
  it('goes down before each voice and comes back after it', () => {
    const s = film(clip(), voice(5, 2));
    expect(dipUnderVoices(s, 'm', options)).toBe(1);
    const at = [4, 5, 6, 7, 8].map((t) => +loudAt(s, 'm', t).toFixed(3));
    expect(at).toEqual([1, 0.3, 0.3, 0.3, 1]);
  });

  it('does the same the second time, and stays down between voices that are close', () => {
    const s = film(clip(), voice(4, 1), voice(5.5, 1));
    dipUnderVoices(s, 'm', options);
    const once = JSON.stringify(s);
    expect(loudAt(s, 'm', 5.2)).toBeCloseTo(0.3);
    expect(dipUnderVoices(s, 'm', options)).toBe(1);
    expect(JSON.stringify(s)).toBe(once);
  });

  it('is down from the start under a voice that is already speaking, and counts only what is heard', () => {
    const s = film(clip(), voice(0, 4));
    dipUnderVoices(s, 'm', options);
    expect(loudAt(s, 'm', 2.5)).toBeCloseTo(0.3);
    // A line that is over after one second, in a clip that is longer.
    const short = film(clip(), voice(5, 6));
    dipUnderVoices(short, 'm', { ...options, durationOf: () => 1 });
    expect(loudAt(short, 'm', 7)).toBeCloseTo(1);
  });

  it('leaves a sound with no voice over it alone', () => {
    const s = film(clip(), voice(14, 2));
    expect(dipUnderVoices(s, 'm', options)).toBe(0);
    expect((s.tracks[1] as { clips: SoundClip[] }).clips[0].points).toBeUndefined();
  });
});

describe('splitClip', () => {
  it('makes two that play on from each other with no gap in the sound', () => {
    const s = film(clip({ from: 1, fadeIn: 1, fadeOut: 1, points: [{ at: 3, level: 1 }, { at: 9, level: 0.4 }] }));
    const whole = [2.5, 5, 6, 7, 11.5].map((t) => loudAt(s, 'm', t));
    const second = splitClip(s, 'm', 6)! as SoundClip;
    const first = (s.tracks[1] as { clips: SoundClip[] }).clips[0];
    expect(first).toMatchObject({ t: 2, length: 4, fadeIn: 1 });
    expect(second).toMatchObject({ t: 6, length: 6, from: 5, fadeOut: 1 });
    expect(first.fadeOut).toBeUndefined();
    expect([loudAt(s, 'm', 2.5), loudAt(s, 'm', 5), loudAt(s, 'm', 6), loudAt(s, second.id, 7), loudAt(s, second.id, 11.5)].map((v) => +v.toFixed(2)))
      .toEqual(whole.map((v) => +v.toFixed(2)));
  });

  it('refuses a time too close to an end', () => {
    expect(canSplitClip(clip(), 2.05)).toBe(false);
    expect(splitClip(film(clip()), 'm', 11.95)).toBeNull();
  });
});
