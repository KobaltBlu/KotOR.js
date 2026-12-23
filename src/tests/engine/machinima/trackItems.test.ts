import { describe, expect, it } from '@jest/globals';
import type { MachinimaTrack } from '@engine/machinima/MachinimaTrack';
import { trackDuration, validateTrack } from '@engine/machinima/MachinimaTrack';
import { MachinimaSession } from '@engine/machinima/MachinimaSession';
import { copyItems, cutItems, moveItems, moveLimits, pasteAfter, pasteClip, removeItems, type TrackItems } from '@engine/machinima/trackItems';
import { setRangePoint, trackRange } from '@engine/machinima/trackRange';
import { moveShots, shotRanges } from '@engine/machinima/trackShots';

const key = (t: number, shot: number, x = t) => ({ t, shot, pos: [x, 0, 0] as [number, number, number], look: { point: [0, 1, 0] as [number, number, number] } });
/** Three shots of 2, 3 and 1 seconds, with a cue in each. */
const make = (): MachinimaTrack => {
  const { track, errors } = validateTrack({
    version: 1, name: 'T', shots: [{ length: 2, name: 'A' }, { length: 3, name: 'B' }, { length: 1, name: 'C' }],
    cameraKeys: [key(0, 0), key(1, 0), key(2, 0), key(2, 1), key(4, 1), key(5, 2)],
    cues: [{ t: 0.5, type: 'fade', dir: 'out', duration: 0.5 }, { t: 3, type: 'timeScale', value: 0.5 }, { t: 5.5, type: 'letterbox', aspect: 2.35 }],
  });
  expect(errors).toEqual([]);
  return track!;
};
const items = (part: Partial<TrackItems>): TrackItems => ({ shots: [], keys: [], cues: [], ...part });
const names = (t: MachinimaTrack) => t.shots!.map((s) => s.name);

describe('moving several things', () => {
  it('moves cues together, and stops all of them at the first limit', () => {
    const t = make();
    moveItems(t, items({ cues: [0, 1] }), 1);
    expect(t.cues!.map((c) => c.t)).toEqual([1.5, 4, 5.5]);
    moveItems(t, items({ cues: [0, 1] }), -10);
    expect(t.cues!.map((c) => c.t)).toEqual([0, 2.5, 5.5]);
    moveItems(t, items({ cues: [0, 1, 2] }), 10);
    expect(t.cues![2].t).toBe(6);
    expect(t.cues![0].t).toBeCloseTo(0.5);
  });

  it('says where they are once they pass others', () => {
    const t = make();
    const moved = t.cues![0];
    const after = moveItems(t, items({ cues: [0] }), 4);
    expect(after.cues).toEqual([1]);
    expect(t.cues![1]).toBe(moved);
  });

  it('keeps keys in their shot and between the others', () => {
    const t = make();
    expect(moveLimits(t, items({ keys: [1] })).max).toBeCloseTo(0.95);
    expect(moveLimits(t, items({ keys: [1, 2] })).max).toBe(0);
    const after = moveItems(t, items({ keys: [4], cues: [1] }), 0.5);
    expect(t.cameraKeys[after.keys[0]].t).toBe(4.5);
    expect(t.cues![after.cues[0]].t).toBe(3.5);
  });

  it('leaves cues on a locked lane', () => {
    const t = make();
    t.cues!.splice(1, 0, { t: 2, type: 'anim', tag: 'pc', anim: 10 });
    t.lanes = [{ id: 'picture', locked: true }];
    moveItems(t, items({ cues: [0, 1] }), 0.5);
    expect(t.cues!.map((c) => c.t)).toEqual([0.5, 2.5, 3, 5.5]);
  });

  it('puts shots together, with their cues', () => {
    const t = make();
    expect(moveShots(t, [0, 2], 1)).toEqual([1, 2]);
    expect(names(t)).toEqual(['B', 'A', 'C']);
    expect(t.cues!.map((c) => [c.type, c.t])).toEqual([['timeScale', 1], ['fade', 3.5], ['letterbox', 5.5]]);
    expect(trackDuration(t)).toBe(6);
  });
});

describe('deleting several things', () => {
  it('deletes shots with the cues during them', () => {
    const t = make();
    expect(removeItems(t, items({ shots: [0, 2] }))).toEqual({ shots: 2, keys: 0, cues: 2, kept: 0 });
    expect(names(t)).toEqual(['B']);
    expect(t.cues!.map((c) => c.t)).toEqual([1]);
  });

  it('deletes a shot once it has no keys, and keeps locked cues', () => {
    const t = make();
    t.lanes = [{ id: 'picture', locked: true }];
    const gone = removeItems(t, items({ keys: [3, 4], cues: [0] }));
    expect(gone.shots).toBe(1);
    expect(gone.kept).toBe(1);
    expect(names(t)).toEqual(['A', 'C']);
    expect(t.cues!.some((c) => c.type === 'fade')).toBe(true);
  });
});

describe('copy and paste', () => {
  it('pastes shots in order after another, as they were', () => {
    const t = make();
    const clip = copyItems(t, items({ shots: [2, 0] }));
    const { items: added } = pasteClip(t, clip, 0, 1);
    expect(added.shots).toEqual([2, 3]);
    expect(names(t)).toEqual(['A', 'B', 'A', 'C', 'C']);
    expect(shotRanges(t).map((s) => s.start)).toEqual([0, 2, 5, 7, 8]);
    expect(t.cameraKeys.filter((k) => k.shot === 2).map((k) => k.t)).toEqual([5, 6, 7]);
    expect(t.cues!.map((c) => c.t)).toEqual([0.5, 3, 8.5]);
    // Another paste is not tied to the first.
    pasteClip(t, clip, 0);
    expect(names(t)).toEqual(['A', 'B', 'A', 'C', 'C', 'A', 'C']);
    expect(validateTrack(t).errors).toEqual([]);
  });

  it('puts a cut shot back as it was, cues and all', () => {
    const t = make();
    const was = JSON.stringify(t);
    const { clip, gone } = cutItems(t, items({ shots: [1] }));
    expect(gone.cues).toBe(1);
    expect(t.cues!.map((c) => c.t)).toEqual([0.5, 2.5]);
    // The playhead was near the start of the shot.
    expect(pasteAfter(t, 2.1)).toBe(0);
    pasteClip(t, clip, 2.1, pasteAfter(t, 2.1));
    expect(JSON.stringify(t)).toBe(was);
  });

  it('cuts every shot without losing or doubling cues', () => {
    const t = make();
    const { clip } = cutItems(t, items({ shots: [0, 1, 2] }));
    pasteClip(t, clip, 0);
    expect(names(t)).toEqual(['A', 'B', 'C']);
    expect(t.cues!.map((c) => c.type)).toEqual(['fade', 'timeScale', 'letterbox']);
    expect(t.cues!.map((c) => c.t)).toEqual([0.5, 3, 5.5]);
  });

  it('pastes cues at a time with their spacing, sooner when they would run past the end', () => {
    const t = make();
    const clip = copyItems(t, items({ cues: [0, 1] }));
    expect(pasteClip(t, clip, 2).items.cues.map((i) => t.cues![i].t)).toEqual([2, 4.5]);
    expect(pasteClip(t, clip, 5).items.cues.map((i) => t.cues![i].t)).toEqual([3.5, 6]);
  });

  it('pastes keys in the shot there, in place of a key at the same time', () => {
    const t = make();
    const clip = copyItems(t, items({ keys: [0, 1, 2] }));
    const { items: added, left } = pasteClip(t, clip, 3);
    expect(left).toBe(0);
    expect(added.keys.map((i) => [t.cameraKeys[i].t, t.cameraKeys[i].shot])).toEqual([[3, 1], [4, 1], [5, 1]]);
    expect(t.cameraKeys.filter((k) => k.shot === 1).length).toBe(4);
    expect(pasteClip(t, clip, 5.5).left).toBe(2);
    expect(validateTrack(t).errors).toEqual([]);
  });

  it('brings along the cast members it needs', () => {
    const from = make();
    from.actors = [{ name: 'Hero', tag: 'pc' }, { name: 'Other', tag: 'npc' }];
    from.cues!.push({ t: 5.8, type: 'face', tag: '@Hero', facing: 0 } as any);
    const to = make();
    pasteClip(to, copyItems(from, items({ cues: [3] })), 1);
    expect(to.actors).toEqual([{ name: 'Hero', tag: 'pc' }]);
    expect(validateTrack(to).errors).toEqual([]);
  });
});

describe('in and out points', () => {
  it('plays only between them', () => {
    const t = make();
    expect(trackRange(t)).toBeNull();
    setRangePoint(t, 'in', 1);
    expect(trackRange(t)).toEqual({ start: 1, end: 6 });
    setRangePoint(t, 'out', 5);
    expect(validateTrack(t).track!.range).toEqual({ in: 1, out: 5 });
    const range = trackRange(t)!;
    const cues: string[] = [];
    const times: number[] = [];
    const session = new MachinimaSession(t, { onCue: (c) => cues.push(c.type), onFrame: (s) => times.push(s) }, { startAt: range.start, endAt: range.end });
    session.start();
    for (let i = 0; i < 100 && session.active; i++) session.tick(0.1);
    expect(times[0]).toBe(1);
    // The last frame is still in the second shot.
    expect(times[times.length - 1]).toBeLessThan(5);
    expect(times[times.length - 1]).toBeCloseTo(5, 2);
    expect(cues).toEqual(['timeScale']);
  });

  it('takes the other away when they cross, and clears', () => {
    const t = make();
    setRangePoint(t, 'in', 1); setRangePoint(t, 'out', 3); setRangePoint(t, 'in', 4);
    expect(t.range).toEqual({ in: 4 });
    setRangePoint(t, 'in', null);
    expect(t.range).toBeUndefined();
  });

  it('counts for nothing off the end of the track', () => {
    const t = make();
    t.range = { in: 20 };
    expect(trackRange(t)).toBeNull();
    t.range = { in: 1, out: 20 };
    expect(trackRange(t)).toEqual({ start: 1, end: 6 });
    expect(validateTrack({ ...t, range: { in: -1 } }).errors).toHaveLength(1);
  });
});
