import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { FOCUS_AMOUNT, FOCUS_NEAREST, FOCUS_RANGE, focusAt, focusLook, focusName, mixFocus } from '@engine/machinima/focus';
import { validateTrack, type MachinimaTrack } from '@engine/machinima/MachinimaTrack';
import { MachinimaDirector } from '@engine/machinima/MachinimaDirector';
import { addActor, removeActor, retag, unknownActors } from '@engine/machinima/trackActors';
import { defaultCue } from '@engine/machinima/cueEdit';
import { Matrix4, Vector3 } from '@math';

const track = (patch: Partial<MachinimaTrack> = {}): MachinimaTrack => ({
  version: 1, name: 'focus', duration: 10, cameraKeys: [{ t: 0, pos: [0, 0, 0], look: { tag: 'pc' } }], ...patch,
});
const at = (tags: Record<string, number>) => (tag: string) => tags[tag];

describe('camera focus', () => {
  it('is all sharp with none set, or when its object is not here', () => {
    expect(focusAt(track(), 5, at({})).amount).toBe(0);
    expect(focusLook({ tag: 'gone' }, at({})).amount).toBe(0);
  });

  it('fills in what is left out, and never focuses behind the lens', () => {
    expect(focusLook({ tag: 'pc' }, at({ pc: 4 }))).toEqual({ distance: 4, range: FOCUS_RANGE, amount: FOCUS_AMOUNT });
    expect(focusLook({ tag: 'pc' }, at({ pc: -4 })).distance).toBe(FOCUS_NEAREST);
  });

  it('pulls between two distances and follows an object that moves meanwhile', () => {
    const t = track({ focus: { distance: 2 }, cues: [{ t: 1, type: 'focus', focus: { tag: 'bastila' }, duration: 2 }] });
    expect(focusAt(t, 1, at({ bastila: 8 })).distance).toBe(2);
    // Half way on the ring is nearer than half way in metres.
    expect(focusAt(t, 2, at({ bastila: 8 })).distance).toBeCloseTo(3.2);
    expect(focusAt(t, 3, at({ bastila: 8 })).distance).toBe(8);
    expect(focusAt(t, 9, at({ bastila: 5 })).distance).toBe(5);
  });

  it('only fades the softness when one side is all sharp', () => {
    const soft = { distance: 3, range: 1, amount: 0.8 }, sharp = { distance: 10, range: 2, amount: 0 };
    expect(mixFocus(sharp, soft, 0.5)).toEqual({ distance: 3, range: 1, amount: 0.4 });
    expect(mixFocus(soft, sharp, 0.5)).toEqual({ distance: 3, range: 1, amount: 0.4 });
  });

  it('goes back to the track\u2019s own on null, and skips a muted lane', () => {
    const t = track({ focus: { distance: 2 }, cues: [{ t: 1, type: 'focus', focus: { distance: 9 }, duration: 0 }, { t: 4, type: 'focus', focus: null, duration: 0 }] });
    expect(focusAt(t, 2, at({})).distance).toBe(9);
    expect(focusAt(t, 5, at({})).distance).toBe(2);
    expect(focusAt({ ...t, lanes: [{ id: 'look', muted: true }] }, 2, at({})).distance).toBe(2);
  });

  it('is named for the timeline', () => {
    expect([focusName(null), focusName({ tag: 'pc' }), focusName({ distance: 3 }), focusName({ tag: 'pc', amount: 0 })]).toEqual(['track\u2019s own', 'pc', '3 m', 'all sharp']);
  });

  it('is checked when a track loads', () => {
    expect(validateTrack(track({ focus: { tag: 'pc', range: 2, amount: 1 }, cues: [defaultCue('focus', 1), { t: 2, type: 'focus', focus: null }] })).errors).toEqual([]);
    expect(validateTrack(track({ focus: {} })).errors).toEqual(['focus needs a tag or a distance']);
    expect(validateTrack(track({ focus: { distance: 0, range: -1, amount: 2 } })).errors).toHaveLength(3);
    expect(validateTrack(track({ focus: { tag: '@Guard' } })).errors).toEqual(['focus uses @Guard, which is not in actors']);
    expect(validateTrack(track({ cues: [{ t: 0, type: 'focus', focus: { tag: '@Guard' } }] })).errors).toHaveLength(1);
  });

  it('follows its object into and out of the cast', () => {
    const t = track({ focus: { tag: 'sith01' }, cues: [{ t: 0, type: 'focus', focus: { tag: 'sith01' } }] });
    retag(t, 'sith01', addActor(t, 'Guard', 'sith01'));
    const cue = t.cues![0] as { focus: { tag: string } };
    expect([t.focus!.tag, cue.focus.tag]).toEqual(['@Guard', '@Guard']);
    expect(unknownActors(t.cues![0], {})).toEqual(['@Guard']);
    removeActor(t, '@Guard');
    expect([t.focus!.tag, cue.focus.tag]).toEqual(['sith01', 'sith01']);
  });
});

describe('the director\u2019s focus', () => {
  const resolveTag = MachinimaDirector.resolveTag;
  afterEach(() => { MachinimaDirector.liveFocus = false; MachinimaDirector.track = null; MachinimaDirector.resolveTag = resolveTag; jest.restoreAllMocks(); });

  it('measures along the view of the camera that draws, and shows only while it should', () => {
    MachinimaDirector.track = track({ focus: { tag: 'pc' } });
    MachinimaDirector.resolveTag = () => new Vector3(6, 3, 1);
    // Looking down +X from (1, 0, 1): its own +Z points back along -X.
    const view = new Matrix4().makeBasis(new Vector3(0, -1, 0), new Vector3(0, 0, 1), new Vector3(-1, 0, 0)).setPosition(1, 0, 1);
    expect(MachinimaDirector.focusNow(view)).toBeNull();
    MachinimaDirector.liveFocus = true;
    // 5 m ahead, however far to the side.
    expect(MachinimaDirector.focusNow(view)!.distance).toBeCloseTo(5);
  });
});
