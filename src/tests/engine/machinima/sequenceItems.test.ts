import { describe, expect, it } from '@jest/globals';
import { sequenceDuration, validateSequence, type MachinimaSequence } from '@engine/machinima/MachinimaSequence';
import { MachinimaSession } from '@engine/machinima/MachinimaSession';
import { copyItems, cutItems, moveItems, moveLimits, moveToTrack, pasteAfter, pasteItems, removeItems, type SequenceItems } from '@engine/machinima/sequenceItems';
import { sequenceRange, setRangePoint } from '@engine/machinima/sequenceRange';
import { moveShots, shotRanges } from '@engine/machinima/sequenceShots';
import { addLayerTrack, clipTracks, findClip, nameTrack, setTrack } from '@engine/machinima/tracks';
import { clipsOf, key, make as build, shot, shotsOf, times, trackOf } from './fixtures';

/** Three shots of 2, 3 and 1 seconds, with a clip in each: a fade, an animation and bars. */
const make = () => build({
  shots: [shot(2, [key(0), key(1), key(2)], { name: 'A' }), shot(3, [key(0), key(2)], { name: 'B' }), shot(1, [key(0)], { name: 'C' })],
  overlay: [{ t: 0.5, length: 0.5, type: 'solid' }, { t: 5.5, length: 0.5, type: 'bars', aspect: 2.35 }],
  actors: { pc: [{ t: 3, type: 'anim', anim: 10 }] },
});
const items = (part: Partial<SequenceItems>): SequenceItems => ({ shots: [], keys: [], clips: [], ...part });
const names = (s: MachinimaSequence) => shotsOf(s).map((x) => x.name);
const shots = (s: MachinimaSequence, ...is: number[]) => is.map((i) => shotsOf(s)[i].id);
const keys = (s: MachinimaSequence, i: number, ...ks: number[]) => ks.map((k) => shotsOf(s)[i].keys[k].id);
/** [fade, bars, anim] */
const clips = (s: MachinimaSequence, ...is: number[]) => is.map((i) => clipsOf(s)[i].id);
const plain = (s: MachinimaSequence) => JSON.parse(JSON.stringify(s, (k, v) => (k === 'id' ? undefined : v)));

describe('moving several things', () => {
  it('moves clips together, and stops all of them at the first limit', () => {
    const s = make();
    const [fade, bars, act] = clips(s, 0, 1, 2);
    const at = () => [fade, bars, act].map((c) => findClip(s, c)!.clip.t);
    moveItems(s, items({ clips: [fade, act] }), 1);
    expect(at()).toEqual([1.5, 5.5, 4]);
    moveItems(s, items({ clips: [fade, act] }), -10);
    expect(at()).toEqual([0, 5.5, 2.5]);
    // The end of the bars is on the end of the last shot.
    expect(moveItems(s, items({ clips: [fade, bars, act] }), 10)).toBe(0);
  });

  it('keeps keys in their shot and between the others', () => {
    const s = make();
    expect(moveLimits(s, items({ keys: keys(s, 0, 1) })).max).toBeCloseTo(0.95);
    expect(moveLimits(s, items({ keys: keys(s, 0, 1, 2) })).max).toBe(0);
    moveItems(s, items({ keys: keys(s, 1, 1), clips: clips(s, 2) }), 0.5);
    expect(shotsOf(s)[1].keys[1].t).toBe(2.5);
    expect(clipsOf(s)[2].t).toBe(3.5);
  });

  it('leaves clips on a locked track', () => {
    const s = make();
    setTrack(trackOf(s, 'overlay'), { locked: true });
    moveItems(s, items({ clips: clips(s, 0, 2) }), 0.5);
    expect(times(s)).toEqual([['solid', 0.5, 1], ['bars', 5.5, 6], ['anim', 3.5]]);
  });

  it('puts clips on another track of their kind only', () => {
    const s = make();
    const layer = addLayerTrack(s, 'overlay');
    expect(moveToTrack(s, [clipsOf(s)[0].id, trackOf(s, 'actor').clips[0].id], layer.id)).toBe(1);
    expect(clipTracks(s).map((t) => t.clips.length)).toEqual([1, 1, 1]);
    expect(moveToTrack(s, [layer.clips[0].id], trackOf(s, 'camera').id)).toBe(0);
  });

  it('puts shots together, with their clips', () => {
    const s = make();
    moveShots(s, shots(s, 0, 2), 1);
    expect(names(s)).toEqual(['B', 'A', 'C']);
    expect(times(s)).toEqual([['solid', 3.5, 4], ['bars', 5.5, 6], ['anim', 1]]);
    expect(sequenceDuration(s)).toBe(6);
  });
});

describe('deleting several things', () => {
  it('deletes shots with the clips during them', () => {
    const s = make();
    expect(removeItems(s, items({ shots: shots(s, 0, 2) }))).toEqual({ shots: 2, keys: 0, clips: 2, kept: 0 });
    expect(names(s)).toEqual(['B']);
    expect(times(s)).toEqual([['anim', 1]]);
  });

  it('deletes a shot once it has no keys, and keeps locked clips', () => {
    const s = make();
    setTrack(trackOf(s, 'overlay'), { locked: true });
    const gone = removeItems(s, items({ keys: keys(s, 1, 0, 1), clips: clips(s, 0) }));
    expect(gone).toMatchObject({ shots: 1, kept: 1 });
    expect(names(s)).toEqual(['A', 'C']);
    expect(trackOf(s, 'overlay').clips).toHaveLength(2);
  });
});

describe('copy and paste', () => {
  it('pastes shots in order after another, as they were, with ids of their own', () => {
    const s = make();
    const board = copyItems(s, items({ shots: shots(s, 2, 0) }));
    const { items: added } = pasteItems(s, board, 0, 1);
    expect(names(s)).toEqual(['A', 'B', 'A', 'C', 'C']);
    expect(added.shots).toEqual(shots(s, 2, 3));
    expect(shotRanges(s).map((r) => r.start)).toEqual([0, 2, 5, 7, 8]);
    expect(times(s)).toEqual([['solid', 0.5, 1], ['bars', 8.5, 9], ['anim', 3]]);
    // Another paste is not tied to the first.
    pasteItems(s, board, 0);
    expect(names(s)).toEqual(['A', 'B', 'A', 'C', 'C', 'A', 'C']);
    const ids = shotsOf(s).flatMap((x) => [x.id, ...x.keys.map((k) => k.id)]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('puts a cut shot back as it was, clips and all', () => {
    const s = make();
    const was = plain(s);
    const { board, gone } = cutItems(s, items({ shots: shots(s, 1) }));
    expect(gone.clips).toBe(1);
    expect(times(s)).toEqual([['solid', 0.5, 1], ['bars', 2.5, 3]]);
    // The playhead was near the start of the shot.
    expect(pasteAfter(s, 2.1)).toBe(0);
    pasteItems(s, board, 2.1, pasteAfter(s, 2.1));
    expect(plain(s)).toEqual(was);
  });

  it('cuts every shot without losing or doubling clips', () => {
    const s = make();
    const { board } = cutItems(s, items({ shots: shots(s, 0, 1, 2) }));
    pasteItems(s, board, 0);
    expect(names(s)).toEqual(['A', 'B', 'C']);
    expect(times(s)).toEqual(times(make()));
  });

  it('pastes clips at a time with their spacing, sooner when they would run past the end', () => {
    const s = make();
    const board = copyItems(s, items({ clips: clips(s, 0, 2) }));
    const at = (ids: string[]) => ids.map((c) => findClip(s, c)!.clip.t);
    expect(at(pasteItems(s, board, 2).items.clips)).toEqual([2, 4.5]);
    expect(at(pasteItems(s, board, 5).items.clips)).toEqual([3.5, 6]);
    expect(clipTracks(s)).toHaveLength(2);
  });

  it('pastes onto a picked track, or one like the track it came from', () => {
    const s = make();
    const layer = addLayerTrack(s, 'overlay');
    const [fade] = clipsOf(s);
    const board = copyItems(s, items({ clips: [fade.id] }));
    const { items: added } = pasteItems(s, board, 2, Infinity, layer.id);
    expect(findClip(s, added.clips[0])!.track).toBe(layer);
    const other = build({ shots: [shot(6)] });
    pasteItems(other, copyItems(s, items({ clips: s.tracks.filter((t) => t.kind !== 'camera').flatMap((t: any) => t.clips.map((c: any) => c.id)) })), 0);
    expect(other.tracks.map((t) => t.kind)).toEqual(['overlay', 'camera', 'actor']);
    setTrack(trackOf(other, 'actor'), { locked: true });
    expect(pasteItems(other, copyItems(s, items({ clips: [trackOf(s, 'actor').clips[0].id] })), 0).left).toBe(1);
  });

  it('pastes keys in the shot there, in place of a key at the same time', () => {
    const s = make();
    const board = copyItems(s, items({ keys: keys(s, 0, 0, 1, 2) }));
    const { items: added, left } = pasteItems(s, board, 3);
    expect(left).toBe(0);
    expect(added.keys).toHaveLength(3);
    expect(shotsOf(s)[1].keys.map((k) => k.t)).toEqual([0, 1, 2, 3]);
    expect(pasteItems(s, board, 5.5).left).toBe(2);
    const empty = build();
    pasteItems(empty, board, 4);
    expect([shotsOf(empty)[0].keys.map((k) => k.t), sequenceDuration(empty)]).toEqual([[0, 1, 2], 3]);
  });

  it('brings along the actors it needs', () => {
    const from = build({ shots: [shot(6)], actors: { npc: [], guard: [{ t: 1, type: 'face', toward: 'npc' }] } });
    nameTrack(from, from.tracks[1], 'Hero');
    nameTrack(from, from.tracks[2], 'Guard');
    const to = make();
    pasteItems(to, copyItems(from, items({ clips: [clipsOf(from)[0].id] })), 1);
    expect(to.tracks.filter((t) => t.kind === 'actor').map((t: any) => [t.name, t.tag, t.clips.length])).toEqual([[undefined, 'pc', 1], ['Hero', 'npc', 0], ['Guard', 'guard', 1]]);
    expect(validateSequence(to).errors).toEqual([]);
  });
});

describe('in and out points', () => {
  it('plays only between them', () => {
    const s = make();
    expect(sequenceRange(s)).toBeNull();
    setRangePoint(s, 'in', 1);
    expect(sequenceRange(s)).toEqual({ start: 1, end: 6 });
    setRangePoint(s, 'out', 5);
    const range = sequenceRange(s)!;
    const ran: string[] = [];
    const frames: number[] = [];
    const session = new MachinimaSession(s, { onClip: (c) => ran.push(c.type), onFrame: (t) => frames.push(t) }, { startAt: range.start, endAt: range.end });
    session.start();
    for (let i = 0; i < 100 && session.active; i++) session.tick(0.1);
    expect(frames[0]).toBe(1);
    // The last frame is still in the second shot.
    expect(frames[frames.length - 1]).toBeLessThan(5);
    expect(frames[frames.length - 1]).toBeCloseTo(5, 2);
    expect(ran).toEqual(['anim']);
  });

  it('takes the other away when they cross, and clears', () => {
    const s = make();
    setRangePoint(s, 'in', 1); setRangePoint(s, 'out', 3); setRangePoint(s, 'in', 4);
    expect(s.range).toEqual({ in: 4 });
    setRangePoint(s, 'in', null);
    expect(s.range).toBeUndefined();
  });

  it('counts for nothing off the end', () => {
    const s = make();
    s.range = { in: 20 };
    expect(sequenceRange(s)).toBeNull();
    s.range = { in: 1, out: 20 };
    expect(sequenceRange(s)).toEqual({ start: 1, end: 6 });
    expect(validateSequence({ ...s, range: { in: -1 } }).errors).toHaveLength(1);
  });
});
