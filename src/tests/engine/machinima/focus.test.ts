import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { FOCUS_AMOUNT, FOCUS_NEAREST, FOCUS_RANGE, focusAt, focusLook, focusName, mixFocus } from '@engine/machinima/focus';
import { validateSequence, type MachinimaSequence } from '@engine/machinima/MachinimaSequence';
import { MachinimaDirector } from '@engine/machinima/MachinimaDirector';
import { nameTrack, removeTrack } from '@engine/machinima/tracks';
import { key, make, shot, shotsOf, trackOf } from './fixtures';
import { Matrix4, Vector3 } from '@math';

const film = (patch: Partial<MachinimaSequence> = {}, keys: any[] = [key(0)], own = {}) => make({ shots: [shot(10, keys, own)], ...patch } as any);
const at = (tags: Record<string, number>) => (tag: string) => tags[tag];

describe('camera focus', () => {
  it('is all sharp with none set, or when its object is not here', () => {
    expect(focusAt(film(), 5, at({})).amount).toBe(0);
    expect(focusLook({ tag: 'gone' }, at({})).amount).toBe(0);
  });

  it('fills in what is left out, and never focuses behind the lens', () => {
    expect(focusLook({ tag: 'pc' }, at({ pc: 4 }))).toEqual({ distance: 4, range: FOCUS_RANGE, amount: FOCUS_AMOUNT });
    expect(focusLook({ tag: 'pc' }, at({ pc: -4 })).distance).toBe(FOCUS_NEAREST);
  });

  it('pulls between two keys and follows an object that moves meanwhile', () => {
    const s = film({ focus: { distance: 2 } }, [key(1, 0, { ease: 'smooth' }), key(3, 0, { focus: { tag: 'bastila' } })]);
    expect(focusAt(s, 1, at({ bastila: 8 })).distance).toBe(2);
    // Half way on the ring is nearer than half way in metres.
    expect(focusAt(s, 2, at({ bastila: 8 })).distance).toBeCloseTo(3.2);
    expect(focusAt(s, 3, at({ bastila: 8 })).distance).toBe(8);
    expect(focusAt(s, 9, at({ bastila: 5 })).distance).toBe(5);
  });

  it('only fades the softness when one side is all sharp', () => {
    const soft = { distance: 3, range: 1, amount: 0.8 }, sharp = { distance: 10, range: 2, amount: 0 };
    expect(mixFocus(sharp, soft, 0.5)).toEqual({ distance: 3, range: 1, amount: 0.4 });
    expect(mixFocus(soft, sharp, 0.5)).toEqual({ distance: 3, range: 1, amount: 0.4 });
  });

  it('is the key\u2019s, then the shot\u2019s, then the sequence\u2019s, and null is all sharp', () => {
    const distance = (s: MachinimaSequence, t = 0) => { const f = focusAt(s, t, at({})); return f.amount ? f.distance : null; };
    expect(distance(film({ focus: { distance: 2 } }))).toBe(2);
    expect(distance(film({ focus: { distance: 2 } }, [key(0)], { focus: { distance: 9 } }))).toBe(9);
    expect(distance(film({ focus: { distance: 2 } }, [key(0)], { focus: null }))).toBeNull();
    expect(distance(film({}, [key(0, 0, { focus: { distance: 4 } })], { focus: { distance: 9 } }))).toBe(4);
    const game = make({ focus: { distance: 2 }, shots: [shot(5, [], { camera: 'game' })] });
    expect(distance(game, 1)).toBe(2);
  });

  it('is named for the studio', () => {
    expect([focusName(null), focusName({ tag: 'pc' }), focusName({ distance: 3 }), focusName({ tag: 'pc', amount: 0 })]).toEqual(['all sharp', 'pc', '3 m', 'all sharp']);
  });

  it('is checked when a sequence loads', () => {
    const errors = (patch: any) => validateSequence({ name: 'x', tracks: [], ...patch }).errors;
    expect(errors({ focus: { tag: 'pc', range: 2, amount: 1 } })).toEqual([]);
    expect(errors({ focus: {} })).toEqual(['focus needs a tag or a distance']);
    expect(errors({ focus: { distance: 0, range: -1, amount: 2 } })).toHaveLength(3);
    expect(errors({ focus: { tag: '@Guard' } })).toEqual(['focus uses @Guard, which no actor track is named']);
    expect(errors({ tracks: [{ kind: 'camera', shots: [shot(1, [key(0, 0, { focus: { tag: '@Guard' } })])] }] })).toHaveLength(1);
  });

  it('follows its object to its name and back', () => {
    const s = film({ focus: { tag: 'sith01' } }, [key(0, 0, { focus: { tag: 'sith01' } })], { focus: { tag: 'sith01' } });
    s.tracks.push({ id: 'g', kind: 'actor', tag: 'sith01', clips: [] });
    const tags = () => [s.focus!.tag, shotsOf(s)[0].focus!.tag, shotsOf(s)[0].keys[0].focus!.tag];
    nameTrack(s, trackOf(s, 'actor'), 'Guard');
    expect(tags()).toEqual(['@Guard', '@Guard', '@Guard']);
    removeTrack(s, 'g');
    expect(tags()).toEqual(['sith01', 'sith01', 'sith01']);
  });
});

describe('the director\u2019s focus', () => {
  const resolveTag = MachinimaDirector.resolveTag;
  afterEach(() => { MachinimaDirector.liveFocus = false; MachinimaDirector.sequence = null; MachinimaDirector.resolveTag = resolveTag; jest.restoreAllMocks(); });

  it('measures along the view of the camera that draws, and shows only while it should', () => {
    MachinimaDirector.sequence = film({ focus: { tag: 'pc' } });
    MachinimaDirector.resolveTag = () => new Vector3(6, 3, 1);
    // Looking down +X from (1, 0, 1): its own +Z points back along -X.
    const view = new Matrix4().makeBasis(new Vector3(0, -1, 0), new Vector3(0, 0, 1), new Vector3(-1, 0, 0)).setPosition(1, 0, 1);
    expect(MachinimaDirector.focusNow(view)).toBeNull();
    MachinimaDirector.liveFocus = true;
    // 5 m ahead, however far to the side.
    expect(MachinimaDirector.focusNow(view)!.distance).toBeCloseTo(5);
  });
});
