import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cueLanes } from '@engine/machinima/cueLanes';
import {
  addActor, findActor, freeActorName, isCueMuted, moveLane, nameActor, recastActor, removeActor, setLane,
} from '@engine/machinima/trackActors';
import { cueProblems, validateTrack, type MachinimaTrack } from '@engine/machinima/MachinimaTrack';
import { MachinimaDirector } from '@engine/machinima/MachinimaDirector';
import { GameState } from '@engine/runtime/GameState';

const scene = (): MachinimaTrack => ({
  version: 1, name: 'cast',
  cameraKeys: [{ t: 0, pos: [0, 0, 0], look: { tag: 'Guard#1' } }, { t: 4, pos: [1, 0, 0], look: { tag: 'pc' } }],
  cues: [
    { t: 0, type: 'anim', tag: 'Guard#1', anim: 106 },
    { t: 1, type: 'face', tag: 'pc', toward: 'guard#1' },
    { t: 2, type: 'attack', tag: 'Guard#1', target: 'pc' },
    { t: 3, type: 'attack', tag: 'pc', target: '' },
  ],
});
const ids = (t: MachinimaTrack) => cueLanes(t.cues, t).map((l) => l.id);

describe('the cast', () => {
  it('naming an object changes every cue, target and aim that used its tag', () => {
    const t = scene();
    expect(nameActor(t, 'guard#1', 'Door guard')).toBe('@Door guard');
    expect(t.actors).toEqual([{ name: 'Door guard', tag: 'guard#1' }]);
    expect(t.cues).toMatchObject([{ tag: '@Door guard' }, { toward: '@Door guard' }, { tag: '@Door guard', target: 'pc' }, { target: '' }]);
    expect(t.cameraKeys[0].look).toEqual({ tag: '@Door guard' });
    expect(validateTrack({ ...t, cues: t.cues!.slice(0, 3) }).errors).toEqual([]);
  });

  it('naming the character leaves a target that is not filled in alone', () => {
    const t = scene();
    nameActor(t, 'pc', 'Hero');
    expect(t.cues![3]).toMatchObject({ tag: '@Hero', target: '' });
    expect(t.cues![2]).toMatchObject({ target: '@Hero' });
  });

  it('renames a member everywhere, capitals included', () => {
    const t = scene();
    nameActor(t, 'guard#1', 'guard');
    nameActor(t, '@guard', 'Guard');
    expect(t.cues![0]).toMatchObject({ tag: '@Guard' });
    nameActor(t, '@GUARD', 'Sentry');
    expect(t.actors).toEqual([{ name: 'Sentry', tag: 'guard#1' }]);
    expect(t.cues![1]).toMatchObject({ toward: '@Sentry' });
  });

  it('recasts a member in one place, and a plain tag wherever it is used', () => {
    const t = scene();
    nameActor(t, 'guard#1', 'Guard');
    const cues = JSON.stringify(t.cues);
    expect(recastActor(t, '@Guard', 'n_trask')).toBe('@Guard');
    expect(t.actors![0].tag).toBe('n_trask');
    expect(JSON.stringify(t.cues)).toBe(cues);
    const plain = scene();
    expect(recastActor(plain, 'guard#1', 'n_trask')).toBe('n_trask');
    expect(plain.cues).toMatchObject([{ tag: 'n_trask' }, { toward: 'n_trask' }, { tag: 'n_trask' }, {}]);
    expect(() => recastActor(t, '@Guard', '@Guard')).toThrow();
  });

  it('removing a member puts its object back by tag', () => {
    const t = scene();
    nameActor(t, 'Guard#1', 'Guard');
    removeActor(t, '@guard');
    expect(t.actors).toBeUndefined();
    // Tags ignore capitals, so every use comes back spelled as the cast had it.
    expect(t.cues).toMatchObject([{ tag: 'Guard#1' }, { toward: 'Guard#1' }, { tag: 'Guard#1' }, { target: '' }]);
    expect(t.cameraKeys).toEqual(scene().cameraKeys);
  });

  it('refuses a blank or taken name, and offers a free one', () => {
    const t = scene();
    addActor(t, 'Guard', 'guard#0');
    expect(() => addActor(t, 'guard', 'guard#1')).toThrow(/already/);
    expect(() => nameActor(t, 'pc', ' @ ')).toThrow(/needs a name/);
    expect(t.actors).toHaveLength(1);
    expect(freeActorName(t, 'Guard')).toBe('Guard 2');
    expect(findActor(t, 'Guard')).toBeUndefined();
  });

  it('is checked with the track', () => {
    const bad = { ...scene(), actors: [{ name: 'a', tag: 'x' }, { name: 'A', tag: '@a' }], lanes: [{ id: 3 }] };
    expect(validateTrack(bad).errors).toEqual(expect.arrayContaining([
      "actors[1].tag must be an object's tag", 'actors[1].name "A" is used twice', 'lanes must be a list of {id, muted, locked}',
    ]));
    const lost = scene();
    lost.cues = [{ t: 0, type: 'anim', tag: '@nobody', anim: 1 }];
    expect(validateTrack(lost).errors).toEqual(['cues[0] uses @nobody, which is not in actors']);
    expect(cueProblems(lost.cues[0], lost)).toEqual(['@nobody is not in the cast']);
  });
});

describe('lane settings', () => {
  it('shows a cast member with no cues yet', () => {
    const t = scene();
    addActor(t, 'Extra', 'n_extra');
    expect(cueLanes(t.cues, t).find((l) => l.id === 'actor:@extra')).toMatchObject({ tag: '@Extra', cues: [] });
  });

  it('muting a lane moves nothing', () => {
    const t = scene();
    t.cues!.push({ t: 3, type: 'fade', dir: 'out' });
    const before = ids(t);
    setLane(t, 'picture', { muted: true });
    setLane(t, 'actor:pc', { locked: true });
    setLane(t, 'actor:pc', { locked: false });
    expect(t.cues!.map((c) => isCueMuted(t, c))).toEqual([false, false, false, false, true]);
    const fresh = scene();
    fresh.cues = t.cues;
    fresh.lanes = [{ id: 'picture', muted: true }];
    expect(ids(fresh)).toEqual(before);
  });

  it('keeps a chosen order, with new lanes beside their usual neighbour', () => {
    const t = scene();
    t.cues!.push({ t: 3, type: 'fade', dir: 'out' });
    expect(ids(t)).toEqual(['actor:pc', 'actor:guard#1', 'picture']);
    moveLane(t, 'picture', 0);
    expect(ids(t)).toEqual(['picture', 'actor:pc', 'actor:guard#1']);
    t.cues!.push({ t: 3, type: 'anim', tag: 'party1', anim: 1 });
    expect(ids(t)).toEqual(['picture', 'actor:pc', 'actor:party1', 'actor:guard#1']);
  });

  it('follows an actor to its new name', () => {
    const t = scene();
    setLane(t, 'actor:guard#1', { muted: true });
    moveLane(t, 'actor:guard#1', 0);
    nameActor(t, 'guard#1', 'Guard');
    expect(cueLanes(t.cues, t)[0]).toMatchObject({ id: 'actor:@guard', muted: true });
  });
});

describe('playing with a cast', () => {
  const guards = [{ id: 1 }, { id: 2 }] as any[];
  let old: any;
  beforeEach(() => {
    old = GameState.GameObjectManager;
    (GameState as any).GameObjectManager = { GetObjectByTag: (tag: string, n = 0) => (tag.toLowerCase() === 'guard' ? guards[n] : undefined) };
  });
  afterEach(() => {
    MachinimaDirector.stop();
    MachinimaDirector.track = null;
    (GameState as any).GameObjectManager = old;
    jest.restoreAllMocks();
  });

  it('keeps the object found at the start when an earlier one goes, and skips muted lanes', () => {
    const [first, second] = guards;
    const t = scene();
    t.cues = [{ t: 0, type: 'anim', tag: 'Guard#1', anim: 106 }, { t: 0, type: 'fade', dir: 'out' }];
    nameActor(t, 'Guard#1', 'Guard');
    setLane(t, 'picture', { muted: true });
    MachinimaDirector.load(t);
    const ran: any[] = [];
    jest.spyOn(MachinimaDirector, 'runCue').mockImplementation((cue) => { ran.push([cue.type, MachinimaDirector.findObject((cue as any).tag)]); });
    void MachinimaDirector.preview();
    expect(ran).toEqual([['anim', second]]);
    guards.shift();
    expect(MachinimaDirector.findObject('@guard')).toBe(second);
    MachinimaDirector.stop();
    expect(MachinimaDirector.findObject('@guard')).toBeUndefined();
    guards.unshift(first);
  });

  it('adds a cue for a cast member where it stands', () => {
    guards[1].position = { x: 4, y: 5, z: 0 };
    const t = scene();
    nameActor(t, 'Guard#1', 'Guard');
    MachinimaDirector.track = t;
    const i = MachinimaDirector.addCue('walkTo', 9, '@Guard');
    expect(t.cues![i]).toEqual({ t: 9, type: 'walkTo', tag: '@Guard', pos: [4, 5, 0] });
  });
});
