/**
 * Shots: their length and order, adding, trimming, splitting, copying and
 * deleting them, and what that does to the clips.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { sequenceDuration, type MachinimaSequence } from '@engine/machinima/MachinimaSequence';
import { evaluateCamera } from '@engine/machinima/cameraEval';
import { samplePath } from '@engine/machinima/pathPlan';
import { setTrack } from '@engine/machinima/tracks';
import {
  addShot, canSplitAt, duplicateShot, isKeyShown, keyViewTime, moveShots, removeKey, removeShot, setShotEase, setShotLength,
  shotAt, shotEase, shotRanges, shownKeys, splitShot, trimShotStart,
} from '@engine/machinima/sequenceShots';
import { clipsOf, key as plainKey, make, shot, shotsOf, times, trackOf } from './fixtures';

const key = (t: number, x: number, extra = {}) => plainKey(t, x, { pos: [x, x / 2, 2], look: { point: [x + 5, 3, 1] }, ...extra });
const anim = (t: number) => ({ t, type: 'anim', anim: 10 });
const black = (t: number, length: number) => ({ t, length, type: 'solid' });
const spans = (s: MachinimaSequence) => shotRanges(s).map((r) => [r.start, r.end]);
const starts = (s: MachinimaSequence) => clipsOf(s).map((c) => c.t);
const id = (s: MachinimaSequence, i: number) => shotsOf(s)[i].id;
const copy = (s: MachinimaSequence): MachinimaSequence => JSON.parse(JSON.stringify(s));
const pose = (s: MachinimaSequence, at: number) => {
  const p = evaluateCamera(s, at)!;
  return [...p.position.toArray(), ...p.quaternion.toArray(), p.fov];
};
const expectSamePlay = (a: MachinimaSequence, b: MachinimaSequence, seconds: number) => {
  for (let i = 0; i <= 200; i++) {
    const at = (seconds * i) / 200;
    const pa = pose(a, at), pb = pose(b, at);
    pa.forEach((n, k) => { if (Math.abs(n - pb[k]) > 1e-6) throw new Error(`differs at ${at}: ${pa} / ${pb}`); });
  }
};
/** Two shots, 0-4 and 4-10, with an action in each and one on the cut. */
const two = () => make({ shots: [shot(4, [key(0, 0), key(4, 8)]), shot(6, [key(0, 50), key(6, 60)])], actors: { pc: [anim(1), anim(3.5), anim(4), anim(7)] } });

describe('adding a shot', () => {
  it('lasts 3 seconds from one key', () => {
    const s = make();
    addShot(s, key(9, 1));
    addShot(s, key(0, 2));
    expect(spans(s)).toEqual([[0, 3], [3, 6]]);
    expect(pose(s, 5.9)).toEqual(pose(s, 3));
  });

  it('goes after the picked shot, and moves the later ones with their clips', () => {
    const s = two();
    addShot(s, key(0, 99), 0);
    expect(spans(s)).toEqual([[0, 4], [4, 7], [7, 13]]);
    expect(starts(s)).toEqual([1, 3.5, 7, 10]);
    expect(shotsOf(s)[1].keys[0].pos[0]).toBe(99);
  });

  it('can be filmed by the game, and mixed with your own', () => {
    const s = two();
    addShot(s, null, 0, 2);
    expect(shotsOf(s)[1]).toMatchObject({ camera: 'game', keys: [], length: 2 });
    expect(evaluateCamera(s, 5)).toBeNull();
    expect(evaluateCamera(s, 3)).not.toBeNull();
    expect(evaluateCamera(s, 6)!.position.x).toBeCloseTo(50);
  });

  it('covers clips that were there first', () => {
    const s = make({ actors: { pc: [anim(8)] } });
    addShot(s, key(0, 1));
    expect(sequenceDuration(s)).toBe(8);
  });
});

describe('the length of a shot', () => {
  it('moves everything after it', () => {
    const s = two();
    setShotLength(s, id(s, 0), 6);
    expect(spans(s)).toEqual([[0, 6], [6, 12]]);
    expect(starts(s)).toEqual([1, 3.5, 6, 9]);
    // The camera stops where it did, and holds.
    expect(pose(s, 5.5).slice(0, 2)).toEqual([8, 4]);
  });

  it('keeps clips of a part cut off in the shot, and gives the move back when it grows again', () => {
    const s = two();
    setShotLength(s, id(s, 0), 2);
    expect(starts(s)).toEqual([1, 1.95, 2, 5]);
    const [first] = shotsOf(s);
    expect(first.keys.map((k) => isKeyShown(first, k))).toEqual([true, false]);
    expect(pose(s, 1.5)).toEqual(pose(two(), 1.5));
    setShotLength(s, id(s, 0), 4);
    expectSamePlay(s, two(), 10);
  });

  it('stretches a clip that lasts across the change, and one on the end of the shot', () => {
    const s = make({ shots: [shot(4), shot(6)], overlay: [black(0, 10), black(3, 1), black(4, 2)] });
    setShotLength(s, id(s, 0), 6);
    expect(times(s)).toEqual([['solid', 0, 12], ['solid', 3, 6], ['solid', 6, 8]]);
    setShotLength(s, id(s, 0), 4);
    expect(times(s)).toEqual([['solid', 0, 10], ['solid', 3, 4], ['solid', 4, 6]]);
  });

  it('leaves clips when told to, on a locked track, and on one that does not follow', () => {
    const s = two();
    setShotLength(s, id(s, 0), 2, false);
    expect(starts(s)).toEqual([1, 3.5, 4, 7]);
    for (const patch of [{ locked: true }, { follow: false }]) {
      const t = two();
      setTrack(trackOf(t, 'actor'), patch);
      setShotLength(t, id(t, 0), 6);
      expect(starts(t)).toEqual([1, 3.5, 4, 7]);
    }
  });

  it('leaves an action on the last shot\u2019s end when it grows, and keeps it in when it shrinks', () => {
    const s = make({ shots: [shot(4, [key(0, 0), key(4, 8)])], actors: { pc: [anim(4)] } });
    setShotLength(s, id(s, 0), 6);
    expect(starts(s)).toEqual([4]);
    setShotLength(s, id(s, 0), 3);
    expect(starts(s)).toEqual([3]);
  });
});

describe('trimming the start of a shot', () => {
  it('drops the first part and moves the rest up, picture and clips together', () => {
    const s = two();
    trimShotStart(s, id(s, 1), 2);
    expect(spans(s)).toEqual([[0, 4], [4, 8]]);
    // The one on the cut stays on it.
    expect(starts(s)).toEqual([1, 3.5, 4, 5]);
    for (const at of [4, 5, 7.9]) pose(s, at).forEach((n, i) => expect(n).toBeCloseTo(pose(two(), at + 2)[i], 6));
  });

  it('gives back what was cut, then holds still before the first key', () => {
    const s = make({ shots: [shot(4, [key(0, 0), key(4, 8)])] });
    const was = copy(s);
    trimShotStart(s, id(s, 0), 1);
    trimShotStart(s, id(s, 0), -1);
    expectSamePlay(s, was, 4);
    trimShotStart(s, id(s, 0), -2);
    expect(spans(s)).toEqual([[0, 6]]);
    expect(pose(s, 1.9)).toEqual(pose(s, 0));
  });

  it('leaves some of the shot, and the clips when only the camera is trimmed', () => {
    const s = two();
    trimShotStart(s, id(s, 0), 50, false);
    expect(spans(s)[0]).toEqual([0, 0.1]);
    expect(starts(s)).toEqual([1, 3.5, 4, 7]);
  });
});

describe('moving a shot', () => {
  const three = () => make({
    shots: [shot(4, [key(0, 0), key(4, 8)]), shot(6, [key(0, 50), key(6, 60)]), shot(2, [key(0, 90), key(2, 91)], { name: 'End' })],
    actors: { pc: [anim(1), anim(4), anim(7), anim(11), anim(12)] },
  });

  it('takes its clips along, but not one that lasts past it', () => {
    const s = three();
    s.tracks.unshift(make({ overlay: [black(0, 12), black(10, 1)] }).tracks[0]);
    moveShots(s, [id(s, 2)], 0);
    expect(shotRanges(s).map((r) => [r.shot.name, r.start, r.end])).toEqual([['End', 0, 2], [undefined, 2, 6], [undefined, 6, 12]]);
    // The action on the end of the take goes just before the new cut.
    expect(times(s)).toEqual([['solid', 0, 12], ['solid', 0, 1], ['anim', 1], ['anim', 1.95], ['anim', 3], ['anim', 6], ['anim', 9]]);
    expect(pose(s, 1)).toEqual(pose(three(), 11));
  });

  it('comes back as it was', () => {
    const s = three();
    trackOf(s, 'actor').clips.pop();
    const before = copy(s);
    moveShots(s, [id(s, 0)], 2);
    expect(spans(s)).toEqual([[0, 6], [6, 8], [8, 12]]);
    moveShots(s, [id(s, 2)], 0);
    expect(s).toEqual(before);
  });
});

describe('splitting a shot', () => {
  it('changes nothing on screen, wherever it is split', () => {
    const base = make({ shots: [shot(10, [key(1, 0, { ease: 'inOut' }), key(4, 8), key(6, 20, { ease: 'out' }), key(8, 21)], { aim: { tag: 'pc' } })] });
    for (const at of [0.5, 1, 2.3, 4, 5.9, 8, 9]) {
      const s = copy(base);
      const second = splitShot(s, at)!;
      expect(second.aim).toEqual({ tag: 'pc' });
      expect(spans(s)).toEqual([[0, at], [at, 10]]);
      expectSamePlay(base, s, 10);
      splitShot(s, at / 2);
      expectSamePlay(base, s, 10);
    }
  });

  it('shows only the keys inside each half, and needs room on both sides', () => {
    const s = two();
    splitShot(s, 2);
    expect(shownKeys(s).map((k) => k.t)).toEqual([0, 4, 4, 10]);
    const t = two();
    expect(canSplitAt(shotRanges(t), 4.01)).toBe(false);
    expect(splitShot(t, 4)).toBeNull();
  });

  it('gives everything in the second half its own id', () => {
    const s = two();
    splitShot(s, 2);
    const ids = shotsOf(s).flatMap((x) => [x.id, ...x.keys.map((k) => k.id)]);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('copying and deleting', () => {
  it('copies the camera, not the clips', () => {
    const s = two();
    duplicateShot(s, id(s, 0));
    expect(spans(s)).toEqual([[0, 4], [4, 8], [8, 14]]);
    expect(starts(s)).toEqual([1, 3.5, 8, 11]);
    expect(pose(s, 6)).toEqual(pose(s, 2));
  });

  it('deletes a shot with its clips, closes the gap, and shortens what lasted across it', () => {
    const s = two();
    s.tracks.unshift(make({ overlay: [black(2, 6)] }).tracks[0]);
    expect(removeShot(s, id(s, 0))).toBe(2);
    expect(spans(s)).toEqual([[0, 6]]);
    expect(times(s)).toEqual([['solid', 0, 4], ['anim', 0], ['anim', 3]]);
  });

  it('leaves the clips when the only shot goes', () => {
    const s = make({ shots: [shot(3)], actors: { pc: [anim(1)] } });
    expect(removeShot(s, id(s, 0))).toBe(0);
    expect([shotsOf(s), starts(s)]).toEqual([[], [1]]);
  });

  it('a shot\u2019s only key takes the shot with it', () => {
    const s = two();
    const [a, b] = shotsOf(s)[0].keys.map((k) => k.id);
    expect(removeKey(s, a)).toBe(false);
    expect(removeKey(s, b)).toBe(true);
    expect(spans(s)).toEqual([[0, 6]]);
  });
});

describe('looking at shots', () => {
  it('shows a key on a cut from its own side', () => {
    const s = two();
    const at = (i: number, k: number) => keyViewTime(s, shotsOf(s)[i].keys[k].id);
    expect(shotAt(shotRanges(s), 4)!.index).toBe(1);
    expect(shotAt(shotRanges(s), at(0, 1))!.index).toBe(0);
    expect([at(1, 0), at(1, 1)]).toEqual([4, 10]);
  });

  it('eases a whole shot at once', () => {
    const [a, b] = shotsOf(two());
    setShotEase(a, 'smooth');
    expect([shotEase(a), shotEase(b)]).toEqual(['smooth', 'linear']);
    a.keys[0].ease = 'in';
    expect(shotEase(a)).toBeNull();
  });

  it('draws only the part of a path the shot shows, and none for the game\u2019s camera', () => {
    const s = two();
    s.interp = 'linear';
    setShotLength(s, id(s, 0), 2);
    const path = samplePath(s);
    expect(path.map((p) => p.jump)).toEqual([false, true, false]);
    expect(path[0].points.slice(-2)[0]).toBeCloseTo(4, 3);
    expect(path[1].points[0]).toBeCloseTo(4, 3);
    expect(path[1].points[2]).toBe(50);
    addShot(s, null, 0);
    expect(samplePath(s).map((p) => p.jump)).toEqual([false, false]);
  });
});
