import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  actorFor, addActor, addLayerTrack, findActor, freeActorName, moveTrack, nameTrack, recastActor, removeTrack, setTrack, trackLabel,
} from '@engine/machinima/tracks';
import { clipProblems, validateSequence, type ActorTrack } from '@engine/machinima/MachinimaSequence';
import { MachinimaDirector } from '@engine/machinima/MachinimaDirector';
import { GameState } from '@engine/runtime/GameState';
import { key, make, shot, shotsOf } from './fixtures';

const scene = () => make({
  shots: [shot(5, [key(0, 0, { look: { tag: 'Guard#1' } }), key(4, 1, { look: { tag: 'pc' } })], { aim: { tag: 'guard#1' } })],
  actors: {
    'Guard#1': [{ t: 0, type: 'anim', anim: 106 }, { t: 2, type: 'attack', target: 'pc' }],
    pc: [{ t: 1, type: 'face', toward: 'guard#1' }],
  },
});
const actor = (s: ReturnType<typeof scene>, tag: string) => actorFor(s, tag)!;
const kinds = (s: ReturnType<typeof scene>) => s.tracks.map((t) => t.kind);

describe('named actors', () => {
  it('naming one changes every target and aim that used its tag', () => {
    const s = scene();
    nameTrack(s, actor(s, 'guard#1'), 'Door guard');
    expect(actor(s, 'pc').clips[0]).toMatchObject({ toward: '@Door guard' });
    expect(shotsOf(s)[0]).toMatchObject({ aim: { tag: '@Door guard' }, keys: [{ look: { tag: '@Door guard' } }, { look: { tag: 'pc' } }] });
    expect(validateSequence(s).errors).toEqual([]);
  });

  it('naming the character leaves a target that is not filled in alone', () => {
    const s = scene();
    const guard = actor(s, 'guard#1');
    guard.clips.push({ id: 'x', t: 3, type: 'attack', target: '' });
    nameTrack(s, actor(s, 'pc'), 'Hero');
    expect(guard.clips.slice(1)).toMatchObject([{ target: '@Hero' }, { target: '' }]);
  });

  it('renames everywhere, capitals included, and a blank name goes back to the tag', () => {
    const s = scene();
    const guard = actor(s, 'guard#1');
    const toward = () => (actor(s, 'pc').clips[0] as any).toward;
    nameTrack(s, guard, 'guard');
    nameTrack(s, guard, 'Guard');
    expect(toward()).toBe('@Guard');
    nameTrack(s, guard, ' ');
    expect([guard.name, toward()]).toEqual([undefined, 'Guard#1']);
  });

  it('recasts a part in one place, and what names an unnamed one by tag follows', () => {
    const s = scene();
    recastActor(s, actor(s, 'guard#1'), 'n_trask');
    expect(actor(s, 'pc').clips[0]).toMatchObject({ toward: 'n_trask' });
    const guard = actor(s, 'n_trask');
    nameTrack(s, guard, 'Guard');
    const before = JSON.stringify(shotsOf(s));
    recastActor(s, guard, 'n_carth');
    expect(guard.tag).toBe('n_carth');
    expect(JSON.stringify(shotsOf(s))).toBe(before);
    expect(() => recastActor(s, guard, '@Guard')).toThrow();
  });

  it('removing one puts its object back by tag', () => {
    const s = scene();
    const guard = actor(s, 'Guard#1');
    nameTrack(s, guard, 'Guard');
    removeTrack(s, guard.id);
    expect(actor(s, 'pc').clips[0]).toMatchObject({ toward: 'Guard#1' });
    expect(validateSequence(s).errors).toEqual([]);
  });

  it('refuses a taken name, and offers a free one', () => {
    const s = scene();
    addActor(s, 'guard#0', 'Guard');
    expect(() => addActor(s, 'guard#1', 'guard')).toThrow(/already/);
    expect(() => addActor(s, 'pc', ' @ ')).toThrow(/needs a name/);
    expect(freeActorName(s, 'Guard')).toBe('Guard 2');
    expect(findActor(s, 'Guard')).toBeUndefined();
  });

  it('is checked with the sequence', () => {
    const errors = validateSequence({ name: 'x', tracks: [{ kind: 'actor', name: 'a', tag: 'x', clips: [] }, { kind: 'actor', name: 'A', tag: '@a', clips: [] }] }).errors;
    expect(errors).toEqual(["tracks[1].tag must be an object's tag", 'tracks[1].name "A" is used twice']);
    const lost = { id: 'c', t: 0, type: 'attack', target: '@nobody' } as const;
    expect(validateSequence({ name: 'x', tracks: [{ kind: 'actor', tag: 'pc', clips: [lost] }] }).errors).toEqual(['tracks[0].clips[0] uses @nobody, which no actor track is named']);
    expect(clipProblems(lost, scene())).toEqual(['@nobody is not the name of an actor track']);
  });
});

describe('ordering tracks', () => {
  it('puts new layers above their kind and new actors at the bottom', () => {
    const s = scene();
    addLayerTrack(s, 'effects');
    const bottom = addLayerTrack(s, 'overlay');
    const top = addLayerTrack(s, 'overlay');
    addActor(s, 'party1');
    expect(kinds(s)).toEqual(['overlay', 'overlay', 'effects', 'camera', 'actor', 'actor', 'actor']);
    expect([trackLabel(s, top), trackLabel(s, bottom), trackLabel(s, s.tracks[2])]).toEqual(['Overlay 2', 'Overlay 1', 'Effects']);
    moveTrack(s, top.id, 1);
    expect(s.tracks[1]).toBe(top);
  });

  it('keeps the camera\u2019s track, and leaves out switches that are off', () => {
    const s = scene();
    removeTrack(s, s.tracks[0].id);
    expect(kinds(s)[0]).toBe('camera');
    const [camera] = s.tracks;
    setTrack(camera, { locked: true, muted: true, follow: false });
    expect(camera).toMatchObject({ locked: true, muted: true, follow: false });
    setTrack(camera, { locked: false, muted: false, follow: true });
    expect(Object.keys(camera).sort()).toEqual(['id', 'kind', 'shots']);
  });
});

describe('playing with actors', () => {
  const guards = [{ id: 1 }, { id: 2 }] as any[];
  let old: any;
  beforeEach(() => {
    old = GameState.GameObjectManager;
    (GameState as any).GameObjectManager = { GetObjectByTag: (tag: string, n = 0) => (tag.toLowerCase() === 'guard' ? guards[n] : undefined) };
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    MachinimaDirector.stop();
    MachinimaDirector.sequence = null;
    (GameState as any).GameObjectManager = old;
    jest.restoreAllMocks();
  });

  it('keeps the object found at the start when an earlier one goes', () => {
    const [first, second] = guards;
    const s = scene();
    const track = actor(s, 'Guard#1') as ActorTrack;
    nameTrack(s, track, 'Guard');
    MachinimaDirector.load(s);
    const ran: any[] = [];
    jest.spyOn(MachinimaDirector, 'runClip').mockImplementation((clip, by) => { ran.push([clip.type, by!.name, MachinimaDirector.findObject('@Guard')]); });
    void MachinimaDirector.preview();
    expect(ran).toEqual([['anim', 'Guard', second]]);
    guards.shift();
    expect(MachinimaDirector.findObject('@guard')).toBe(second);
    MachinimaDirector.stop();
    expect(MachinimaDirector.findObject('@guard')).toBeUndefined();
    guards.unshift(first);
  });

  it('adds a clip for an actor where they stand', () => {
    guards[1].position = { x: 4, y: 5, z: 0 };
    const s = scene();
    const track = actor(s, 'Guard#1');
    nameTrack(s, track, 'Guard');
    MachinimaDirector.sequence = s;
    for (const on of [track.id, '@Guard']) {
      const id = MachinimaDirector.addClip('walkTo', 9, on);
      expect(track.clips.find((c) => c.id === id)).toEqual({ id, t: 9, type: 'walkTo', pos: [4, 5, 0] });
    }
  });
});
