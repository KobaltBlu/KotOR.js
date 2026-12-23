/**
 * Shots with their own length: what a track from before them becomes, and
 * adding, trimming, splitting, copying and deleting shots.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { trackDuration, validateTrack, type MachinimaTrack } from '@engine/machinima/MachinimaTrack';
import { evaluateCamera } from '@engine/machinima/trackEval';
import { MACHINIMA_PRESETS } from '@engine/machinima/presets';
import { samplePath } from '@engine/machinima/pathPlan';
import {
  addShot, canSplitAt, duplicateShot, fitShots, moveShots, isKeyShown, keyViewTime, NEW_SHOT_SECONDS, removeKey, removeShot,
  setShotEase, setShotLength, shotAt, shotEase, shotRanges, shownKeys, splitShot, trimShotStart,
} from '@engine/machinima/trackShots';

const key = (t: number, x: number, extra: Record<string, unknown> = {}) => ({ t, pos: [x, x / 2, 2], look: { point: [x + 5, 3, 1] }, ...extra }) as any;
const fade = (t: number) => ({ t, type: 'fade', dir: 'out' }) as any;
const make = (patch: Partial<MachinimaTrack>): MachinimaTrack => {
  const { track, errors } = validateTrack({ version: 1, name: 'x', cameraKeys: [key(0, 0)], ...patch });
  expect(errors).toEqual([]);
  return track!;
};
const spans = (t: MachinimaTrack) => shotRanges(t).map((s) => [s.start, s.end]);
const cueTimes = (t: MachinimaTrack) => (t.cues ?? []).map((c) => c.t);
const pose = (t: MachinimaTrack, at: number) => {
  const p = evaluateCamera(t, at);
  return [...p.position.toArray(), ...p.quaternion.toArray(), p.fov];
};
const expectSamePlay = (a: MachinimaTrack, b: MachinimaTrack, seconds: number, steps = 200) => {
  for (let i = 0; i <= steps; i++) {
    const at = (seconds * i) / steps;
    const pa = pose(a, at), pb = pose(b, at);
    pa.forEach((n, k) => { if (Math.abs(n - pb[k]) > 1e-6) throw new Error(`differs at ${at}: ${pa} / ${pb}`); });
  }
};
/** Two shots: 0-4 moving, 4-10 moving, with a cue in each and one on the cut. */
const two = (): MachinimaTrack => make({ cameraKeys: [key(0, 0), key(4, 8), key(4, 50), key(10, 60)], cues: [fade(1), fade(3.5), fade(4), fade(7)] });

describe('tracks from before shots had a length', () => {
  it('play every preset as before, for as long', () => {
    for (const { track } of MACHINIMA_PRESETS) {
      const fitted = make(track);
      expect(trackDuration(fitted)).toBeCloseTo(trackDuration(track), 6);
      if (track.camera === 'game') { expect(fitted.shots).toBeUndefined(); continue; }
      expect(fitted.duration).toBeUndefined();
      expectSamePlay(track, fitted, trackDuration(track), 400);
    }
  });

  it('get a shot for each cut, and hold to the end of the take', () => {
    expect(spans(two())).toEqual([[0, 4], [4, 10]]);
    expect(two().cameraKeys.map((k) => k.shot)).toEqual([0, 0, 1, 1]);
    expect(spans(make({ cameraKeys: [key(0, 0), key(2, 5)], duration: 9 }))).toEqual([[0, 9]]);
    expect(spans(make({ cameraKeys: [key(0, 0), key(2, 5)], cues: [fade(6)] }))).toEqual([[0, 6]]);
  });

  it('give one key with no length a few seconds', () => {
    const t = make({});
    expect(trackDuration(t)).toBe(NEW_SHOT_SECONDS);
    expect(pose(t, 2)).toEqual(pose(t, 0));
  });

  it('keep a take that ends part-way through a move', () => {
    const old = { version: 1, name: 'x', duration: 3, cameraKeys: [key(0, 0), key(4, 8), key(6, 20)] } as MachinimaTrack;
    const t = make(old);
    expect(trackDuration(t)).toBe(3);
    expectSamePlay(old, t, 3);
  });

  it('keep a take that ends before a later shot, and the shot', () => {
    const t = make({ duration: 3, cameraKeys: [key(0, 0), key(4, 8), key(4, 50), key(10, 60)] });
    expect(trackDuration(t)).toBe(3);
    expect(t.cameraKeys).toHaveLength(4);
  });

  it('play the same with keys sharing a time in every place', () => {
    for (const times of [[0, 0, 4], [0, 4, 4], [0, 4, 4, 4, 8], [2, 2, 5], [1, 3], [0, 0, 0]]) {
      const old = { version: 1, name: 'x', cameraKeys: times.map((t, i) => key(t, i * 7 + 1)) } as MachinimaTrack;
      const t = make(old);
      expect(t.cameraKeys).toHaveLength(times.length);
      expectSamePlay(old, t, Math.max(...times));
    }
  });

  it('survive saving and opening unchanged', () => {
    const t = two();
    splitShot(t, 2);
    t.shots![0].name = 'Opening';
    expect(make(JSON.parse(JSON.stringify(t)))).toEqual(t);
  });
});

describe('checking shots', () => {
  it('reports what is wrong with them', () => {
    const { errors } = validateTrack({ name: 'x', shots: [{ length: 0 }, { length: 2, name: 4 }], cameraKeys: [key(0, 0, { shot: 7 }), key(-1, 0)] });
    expect(errors).toEqual(expect.arrayContaining([
      'shots[0].length must be > 0', 'shots[1].name must be a string',
      'cameraKeys[0].shot must be the number of a shot, from 0', 'cameraKeys[1].t must be a time \u2265 0',
    ]));
  });

  it('puts keys with no shot in the one at their time, and drops a shot with none', () => {
    const t = make({ shots: [{ length: 2 }, { length: 2 }], cameraKeys: [key(0, 0), key(2, 5), key(5, 9)] });
    expect(t.cameraKeys.map((k) => k.shot)).toEqual([0, 1, 1]);
    expect(spans(t)).toEqual([[0, 2], [2, 5]]);
    t.cameraKeys.splice(0, 1);
    fitShots(t);
    expect(spans(t)).toEqual([[0, 3]]);
    expect(t.cameraKeys.map((k) => k.t)).toEqual([0, 3]);
  });
});

describe('adding a shot', () => {
  it('lasts 3 seconds from one key', () => {
    const t = make({ camera: 'game', duration: 5, cameraKeys: [] });
    delete t.camera; delete t.duration;
    expect(addShot(t, key(9, 1))).toBe(0);
    expect(spans(t)).toEqual([[0, 3]]);
    expect(addShot(t, key(0, 2))).toBe(1);
    expect(spans(t)).toEqual([[0, 3], [3, 6]]);
    expect(pose(t, 5.9)).toEqual(pose(t, 3));
  });

  it('goes after the picked shot, and moves the later ones with their cues', () => {
    const t = two();
    expect(addShot(t, key(0, 99), 0)).toBe(1);
    expect(spans(t)).toEqual([[0, 4], [4, 7], [7, 13]]);
    expect(cueTimes(t)).toEqual([1, 3.5, 7, 10]);
    expect(t.cameraKeys.map((k) => [k.shot, k.t])).toEqual([[0, 0], [0, 4], [1, 4], [2, 7], [2, 13]]);
  });

  it('covers cues that were there first', () => {
    const t = { version: 1, name: 'x', cameraKeys: [], cues: [fade(8)] } as MachinimaTrack;
    addShot(t, key(0, 1));
    expect(trackDuration(t)).toBe(8);
  });
});

describe('the length of a shot', () => {
  it('moves everything after it', () => {
    const t = two();
    setShotLength(t, 0, 6);
    expect(spans(t)).toEqual([[0, 6], [6, 12]]);
    expect(cueTimes(t)).toEqual([1, 3.5, 6, 9]);
    // The camera stops where it did, and holds.
    expect(pose(t, 5.5).slice(0, 2)).toEqual([8, 4]);
  });

  it('keeps cues of a part cut off in the shot, and gives the move back when it grows again', () => {
    const t = two();
    setShotLength(t, 0, 2);
    expect(spans(t)).toEqual([[0, 2], [2, 8]]);
    expect(cueTimes(t)).toEqual([1, 1.95, 2, 5]);
    const shots = shotRanges(t);
    expect(t.cameraKeys.map((k, i) => isKeyShown(shots.find((s) => i <= s.last)!, k))).toEqual([true, false, true, true]);
    expect(pose(t, 1.5)).toEqual(pose(two(), 1.5));
    setShotLength(t, 0, 4);
    expectSamePlay(t, two(), 10);
  });

  it('can leave every cue where it is', () => {
    const t = two();
    setShotLength(t, 0, 2, false);
    expect(spans(t)).toEqual([[0, 2], [2, 8]]);
    expect(cueTimes(t)).toEqual([1, 3.5, 4, 7]);
  });

  it('leaves cues on a locked lane where they are', () => {
    const t = two();
    t.lanes = [{ id: 'picture', locked: true }];
    setShotLength(t, 0, 6);
    expect(cueTimes(t)).toEqual([1, 3.5, 4, 7]);
  });

  it('leaves a cue on the last shot\u2019s end when it grows, and keeps it in when it shrinks', () => {
    const t = make({ cameraKeys: [key(0, 0), key(4, 8)], cues: [fade(4)] });
    setShotLength(t, 0, 6);
    expect(cueTimes(t)).toEqual([4]);
    setShotLength(t, 0, 3);
    expect(cueTimes(t)).toEqual([3]);
  });
});

describe('trimming the start of a shot', () => {
  it('drops the first part and moves the rest up, picture and cues together', () => {
    const t = two();
    trimShotStart(t, 1, 2);
    expect(spans(t)).toEqual([[0, 4], [4, 8]]);
    // The one on the cut stays on it.
    expect(cueTimes(t)).toEqual([1, 3.5, 4, 5]);
    for (const at of [4, 5, 7.9]) expect(pose(t, at)).toEqual(pose(two(), at + 2));
  });

  it('moves later shots up too', () => {
    const t = two();
    trimShotStart(t, 0, 1.5);
    expect(spans(t)).toEqual([[0, 2.5], [2.5, 8.5]]);
    expect(cueTimes(t)).toEqual([0, 2, 2.5, 5.5]);
  });

  it('gives back what was cut, then holds still before the first key', () => {
    const t = make({ cameraKeys: [key(0, 0), key(4, 8)] });
    trimShotStart(t, 0, 1);
    const saved = make(JSON.parse(JSON.stringify(t)));
    trimShotStart(saved, 0, -1);
    expectSamePlay(saved, make({ cameraKeys: [key(0, 0), key(4, 8)] }), 4);
    trimShotStart(saved, 0, -2);
    expect(spans(saved)).toEqual([[0, 6]]);
    expect(pose(saved, 1.9)).toEqual(pose(saved, 0));
  });

  it('leaves some of the shot, and the cues when only the camera is trimmed', () => {
    const t = two();
    trimShotStart(t, 0, 50, false);
    expect(spans(t)[0]).toEqual([0, 0.1]);
    expect(cueTimes(t)).toEqual([1, 3.5, 4, 7]);
  });
});

describe('moving a shot', () => {
  const three = () => make({
    cameraKeys: [key(0, 0), key(4, 8), key(4, 50), key(10, 60), key(10, 90), key(12, 91)], shots: undefined,
    cues: [fade(1), fade(4), fade(7), fade(11), fade(12)],
  });

  it('takes its cues along', () => {
    const t = three();
    t.shots![2].name = 'End';
    moveShots(t, [2], 0);
    expect(shotRanges(t).map((s) => [s.name, s.start, s.end])).toEqual([['End', 0, 2], [undefined, 2, 6], [undefined, 6, 12]]);
    // The cue on the end of the take goes just before the new cut.
    expect(cueTimes(t)).toEqual([1, 1.95, 3, 6, 9]);
    expect(pose(t, 1)).toEqual(pose(three(), 11));
    expect(pose(t, 5)).toEqual(pose(three(), 3));
  });

  it('comes back as it was', () => {
    const t = three();
    t.cues!.pop();
    const before = JSON.parse(JSON.stringify(t));
    moveShots(t, [0], 2);
    expect(spans(t)).toEqual([[0, 6], [6, 8], [8, 12]]);
    moveShots(t, [2], 0);
    expect(t).toEqual(before);
  });

  it('leaves locked lanes, and every cue when only the camera moves', () => {
    const t = three();
    moveShots(t, [0], 1, false);
    expect(cueTimes(t)).toEqual([1, 4, 7, 11, 12]);
    const locked = three();
    locked.lanes = [{ id: 'picture', locked: true }];
    moveShots(locked, [0], 1);
    expect(cueTimes(locked)).toEqual([1, 4, 7, 11, 12]);
  });
});

describe('splitting a shot', () => {
  it('changes nothing on screen, wherever it is split', () => {
    const base = make({ cameraKeys: [key(1, 0, { ease: 'inOut' }), key(4, 8), key(6, 20, { ease: 'out' }), key(8, 21)], duration: 10 });
    for (const at of [0.5, 1, 2.3, 4, 5.9, 8, 9]) {
      const t = make(base);
      expect(splitShot(t, at)).toBe(1);
      expect(spans(t)).toEqual([[0, at], [at, 10]]);
      expectSamePlay(base, t, 10);
      const again = make(t);
      splitShot(again, at / 2);
      expectSamePlay(base, again, 10);
    }
  });

  it('shows only the keys inside each half', () => {
    const t = two();
    splitShot(t, 2);
    expect(shownKeys(t).map((i) => t.cameraKeys[i].t)).toEqual([0, 4, 4, 10]);
  });

  it('needs room on both sides', () => {
    const t = two();
    expect(canSplitAt(shotRanges(t), 4.01)).toBe(false);
    expect(splitShot(t, 4)).toBe(-1);
    expect(spans(t)).toHaveLength(2);
  });
});

describe('copying and deleting', () => {
  it('copies the camera, not the cues', () => {
    const t = two();
    expect(duplicateShot(t, 0)).toBe(1);
    expect(spans(t)).toEqual([[0, 4], [4, 8], [8, 14]]);
    expect(cueTimes(t)).toEqual([1, 3.5, 8, 11]);
    expect(pose(t, 6)).toEqual(pose(t, 2));
  });

  it('deletes a shot with its cues and closes the gap', () => {
    const t = two();
    expect(removeShot(t, 0)).toBe(2);
    expect(spans(t)).toEqual([[0, 6]]);
    expect(cueTimes(t)).toEqual([0, 3]);
    expect(t.cameraKeys.map((k) => [k.shot, k.t])).toEqual([[0, 0], [0, 6]]);
  });

  it('leaves the cues when the only shot goes', () => {
    const t = make({ cues: [fade(1)] });
    expect(removeShot(t, 0)).toBe(0);
    expect([t.cameraKeys, t.shots, cueTimes(t)]).toEqual([[], undefined, [1]]);
  });

  it('a shot\u2019s only key takes the shot with it', () => {
    const t = two();
    expect(removeKey(t, 0)).toBe(false);
    expect(spans(t)).toEqual([[0, 4], [4, 10]]);
    expect(removeKey(t, 0)).toBe(true);
    expect(spans(t)).toEqual([[0, 6]]);
  });
});

describe('looking at shots', () => {
  it('shows a key on a cut from its own side', () => {
    const t = two();
    expect(shotAt(shotRanges(t), 4)!.index).toBe(1);
    expect(shotAt(shotRanges(t), keyViewTime(t, 1))!.index).toBe(0);
    expect(keyViewTime(t, 2)).toBe(4);
    expect(keyViewTime(t, 3)).toBe(10);
  });

  it('eases a whole shot at once', () => {
    const t = two();
    setShotEase(t, 0, 'smooth');
    expect(shotRanges(t).map((s) => shotEase(t, s))).toEqual(['smooth', 'linear']);
    t.cameraKeys[0].ease = 'in';
    expect(shotEase(t, shotRanges(t)[0])).toBeNull();
  });

  it('draws only the part of a path the shot shows', () => {
    const t = make({ interp: 'linear', cameraKeys: [key(0, 0), key(4, 8), key(4, 50), key(10, 60)] });
    setShotLength(t, 0, 2);
    const path = samplePath(t);
    expect(path.map((s) => s.jump)).toEqual([false, true, false]);
    expect(path[0].points.slice(-2)[0]).toBeCloseTo(4, 3);
    expect(path[1].points[0]).toBeCloseTo(4, 3);
    expect(path[1].points[2]).toBe(50);
  });
});
