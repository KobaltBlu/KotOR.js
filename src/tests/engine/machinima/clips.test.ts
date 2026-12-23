/**
 * Adding and editing clips from the studio: every new clip starts out able to
 * play (or says what it still needs), and the director adds it for the
 * character where it stands.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockPc = { position: { x: 1.23456, y: -4, z: 0.5 }, rotation: { z: 1.5 }, getName: () => 'Trask', getTag: () => '' };
const mockAlly = { position: { x: 0, y: 0, z: 0 }, rotation: { z: 0 }, getName: () => 'Carth' };

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    Mode: 0, State: 0, clientCameraMode: 0, currentCamera: undefined as any, camera: undefined as any,
    module: undefined as any,
    PartyManager: { getCurrentPlayer: () => mockPc, get party() { return [mockPc, mockAlly]; } },
  },
}));
jest.mock('@engine/render/FollowerCamera', () => ({
  FollowerCamera: { navigateBaseSpeed: 8, beginNavigate: jest.fn(), endNavigate: jest.fn(), placeNavigate: jest.fn() },
}));
jest.mock('@engine/runtime/EngineModeController', () => ({ EngineModeController: { SetEngineMode: jest.fn() } }));

import { GameState } from '@engine/runtime/GameState';
import { MachinimaDirector } from '@engine/machinima/MachinimaDirector';
import {
  CLIP_ANIMATIONS, CLIP_INFO, CLIP_KIND, clipLength, clipSummary, clipTypesOn, clipWeight, defaultClip, fadeClip, setClipLength, snapPoint, stackRows, trimClipStart,
} from '@engine/machinima/clips';
import { clipProblems, validateSequence, type Clip, type ClipType } from '@engine/machinima/MachinimaSequence';
import { key, make, shot, times, trackOf } from './fixtures';

const TYPES = Object.keys(CLIP_KIND) as ClipType[];

describe('defaultClip', () => {
  it('starts each clip ready to play, except those that need a name typed in', () => {
    const needInput = new Set(['script', 'attack', 'use', 'useItem', 'sound']);
    for (const type of TYPES) {
      expect(CLIP_INFO[type].label).toBeTruthy();
      const problems = clipProblems(defaultClip(type, 1, { pos: [1, 2, 3], facing: 0.5 }) as Clip);
      if (needInput.has(type)) expect(problems).toHaveLength(1);
      else expect({ type, problems }).toEqual({ type, problems: [] });
    }
    expect(clipTypesOn('overlay')).toEqual(['title', 'image', 'bars', 'solid']);
  });

  it('places walks and moves where the actor stands', () => {
    expect(defaultClip('walkTo', 2.00004, { pos: [1.23456, 2, 3] })).toEqual({ t: 2, type: 'walkTo', pos: [1.235, 2, 3] });
    expect(defaultClip('move', 0, { pos: [0, 0, 0], facing: 1.234567 })).toMatchObject({ facing: 1.23457 });
    expect(defaultClip('face', -1)).toMatchObject({ t: 0, facing: 0 });
  });

  it('ends overlays and effects with the sequence when they would run past it', () => {
    expect(defaultClip('bars', 1, { end: 10 })).toMatchObject({ length: 3 });
    expect(defaultClip('bars', 8, { end: 10 })).toMatchObject({ length: 2 });
    expect(defaultClip('bars', 10, { end: 10 })).toMatchObject({ length: 3 });
  });

  it('words what is missing for the clip\u2019s form', () => {
    expect(clipProblems(defaultClip('script', 0) as Clip)).toEqual(['script must be a script name']);
    expect(clipProblems({ id: 'a', t: 0, type: 'face' })).toEqual(['needs facing or toward']);
    expect(clipProblems({ id: 'a', t: 0, type: 'attack', target: '@Guard' }, make())).toEqual(['@Guard is not the name of an actor track']);
  });
});

describe('how long a clip lasts', () => {
  it('is its length, or up to the actor', () => {
    expect(clipLength({ id: 'a', t: 0, type: 'solid', length: 2 })).toBe(2);
    expect(clipLength({ id: 'a', t: 0, type: 'anim', anim: 1 })).toBeUndefined();
    expect(clipLength({ id: 'a', t: 0, type: 'walkTo', pos: [0, 0, 0] })).toBeUndefined();
  });

  it('is left out again when an animation gets the length it has anyway', () => {
    const clip: Clip = { id: 'a', t: 0, type: 'anim', anim: 1 };
    setClipLength(clip, 2.5, 4);
    expect(clip.length).toBe(2.5);
    setClipLength(clip, 4, 4);
    expect('length' in clip).toBe(false);
    const walk: Clip = { id: 'a', t: 0, type: 'walkTo', pos: [0, 0, 0] };
    setClipLength(walk, 3);
    expect('length' in walk).toBe(false);
  });

  it('keeps its end when its start is dragged', () => {
    const clip: Clip = { id: 'a', t: 2, length: 3, type: 'solid' };
    trimClipStart(clip, 1);
    expect(clip).toMatchObject({ t: 1, length: 4 });
    trimClipStart(clip, 9);
    expect(clip.t + clip.length).toBeCloseTo(5);
    expect(clip.length).toBeCloseTo(0.1);
  });

  it('eases in and out, whole in between', () => {
    const clip = { t: 2, length: 4, fadeIn: 1, fadeOut: 2 };
    expect([1.9, 2, 2.5, 3, 4, 5, 6].map((t) => clipWeight(clip, t, 9))).toEqual([0, 0, 0.5, 1, 1, 0.5, 0]);
    expect(clipWeight({ t: 0, length: 4 }, 4, 9)).toBe(0);
    // One that lasts to the end stays on for what is held there.
    expect(clipWeight({ t: 0, length: 4 }, 4, 4)).toBe(1);
  });

  it('makes a fade out to black that stays black, and one in from it', () => {
    const weight = (clip: any, t: number) => clipWeight(clip, t, 6);
    const out = fadeClip('out', 4, 6);
    expect([4, 5, 6].map((t) => weight(out, t))).toEqual([0, 1, 1]);
    const into = fadeClip('in', 0);
    expect([0, 0.5, 1].map((t) => weight(into, t))).toEqual([1, 0.5, 0]);
  });
});

describe('clips on the timeline', () => {
  it('stacks clips whose bars overlap, and snaps to the nearest point', () => {
    expect(stackRows([{ start: 0, width: 10 }, { start: 5, width: 3 }, { start: 12, width: 8 }], 1)).toEqual([0, 1, 0]);
    expect(snapPoint(4.9, [0, 5, 6], 0.2)).toBe(5);
    expect(snapPoint(4, [0, 5, 6], 0.2)).toBeUndefined();
  });

  it('tells looping animations from once-off ones', () => {
    expect(CLIP_ANIMATIONS.find((a) => a.id === 5)).toMatchObject({ name: 'Talk', loop: true });
    expect(CLIP_ANIMATIONS.find((a) => a.id === 106)).toMatchObject({ name: 'Greeting', loop: false });
    expect(new Set(CLIP_ANIMATIONS.map((a) => a.id)).size).toBe(CLIP_ANIMATIONS.length);
  });

  it('sums a clip up in a few words', () => {
    expect(clipSummary({ id: 'a', t: 0, type: 'anim', anim: 106 })).toBe('Greeting');
    expect(clipSummary({ id: 'a', t: 0, type: 'attack', target: 'sith' })).toBe('\u2192 sith');
    expect(clipSummary({ id: 'a', t: 0, type: 'useItem', item: 'medpac' })).toBe('medpac');
    expect(clipSummary({ id: 'a', t: 0, type: 'useItem', item: 'frag', target: 'sith' })).toBe('frag \u2192 sith');
    expect(clipSummary({ ...fadeClip('out', 0), id: 'a' })).toBe('fade out');
    expect(clipSummary({ id: 'a', t: 0, length: 1, type: 'bars', aspect: 2.39 })).toBe('2.39:1');
  });
});

describe('MachinimaDirector.addClip', () => {
  beforeEach(() => {
    MachinimaDirector.state = 'idle';
    MachinimaDirector.load(make({ shots: [shot(6)], actors: { pc: [{ t: 1, type: 'flourish' }, { t: 3, type: 'flourish' }] } }));
  });
  afterEach(() => { MachinimaDirector.sequence = null; });

  it('adds in time order, after clips at the same time, set up for the actor', () => {
    const id = MachinimaDirector.addClip('move', 1);
    MachinimaDirector.addClip('anim', 1);
    const { clips } = trackOf(MachinimaDirector.sequence!, 'actor');
    expect(clips.map((c: Clip) => c.type)).toEqual(['flourish', 'move', 'anim', 'flourish']);
    expect(clips[1]).toEqual({ id, t: 1, type: 'move', pos: [1.235, -4, 0.5], facing: 1.5 });
    expect(validateSequence(MachinimaDirector.sequence).errors).toEqual([]);
  });

  it('makes the track it needs, and undoes as one step', () => {
    MachinimaDirector.addClip('bars', 4);
    MachinimaDirector.addClip('anim', 0, 'party1');
    expect(MachinimaDirector.sequence!.tracks.map((t) => t.kind)).toEqual(['overlay', 'camera', 'actor', 'actor']);
    expect(times(MachinimaDirector.sequence!)[0]).toEqual(['bars', 4, 6]);
    MachinimaDirector.undo();
    MachinimaDirector.undo();
    expect(MachinimaDirector.sequence!.tracks).toHaveLength(2);
  });

  it('starts a sequence when none is loaded', () => {
    MachinimaDirector.sequence = null;
    MachinimaDirector.placeClip(fadeClip('out', 0.5));
    expect(times(MachinimaDirector.sequence!)).toEqual([['solid', 0.5, 1.5]]);
  });
});

describe('MachinimaDirector.sceneTags', () => {
  it('lists the party, then area objects once per tag', () => {
    (GameState as any).module = {
      area: {
        creatures: [{ getTag: () => 'sith_guard', getName: () => 'Sith Soldier' }, { getTag: () => 'SITH_GUARD', getName: () => 'Sith Soldier' }],
        doors: [{ getTag: () => 'end_door', getName: () => '' }],
        placeables: [{ getTag: () => '', getName: () => 'Crate' }],
      },
    };
    expect(MachinimaDirector.sceneTags()).toEqual([
      { tag: 'pc', kind: 'party', name: 'Trask', count: 1 },
      { tag: 'party1', kind: 'party', name: 'Carth', count: 1 },
      { tag: 'sith_guard', kind: 'creature', name: 'Sith Soldier', count: 2 },
      { tag: 'end_door', kind: 'door', name: '', count: 1 },
    ]);
    (GameState as any).module = undefined;
  });
});

describe('how long an animation takes', () => {
  const lengths: Record<number, number> = { 10040: 7.5 };
  const track = (tag = 'dancer') => ({ id: 'a', kind: 'actor' as const, tag, clips: [] as any[] });
  beforeEach(() => {
    const dancer = { getAnimationLength: (id: number) => lengths[id] ?? 0 };
    (GameState as any).GameObjectManager = { GetObjectByTag: (tag: string) => (tag === 'dancer' ? dancer : undefined) };
  });

  it('is one pass of it on whoever plays the track, shorter when played faster', () => {
    expect(MachinimaDirector.animSeconds({ anim: 7 }, track())).toBe(7.5);
    expect(MachinimaDirector.animSeconds({ anim: 7, speed: 2 }, track())).toBe(3.75);
  });

  it('is unknown when they are not here or lack the animation', () => {
    expect(MachinimaDirector.animSeconds({ anim: 7 }, track('nobody'))).toBeUndefined();
    expect(MachinimaDirector.animSeconds({ anim: 8 }, track())).toBeUndefined();
  });

  it('is the clip\u2019s own length when it has one', () => {
    expect(MachinimaDirector.clipSeconds({ id: 'c', t: 0, type: 'anim', anim: 7, length: 2 }, track())).toBe(2);
    expect(MachinimaDirector.clipSeconds({ id: 'c', t: 0, type: 'anim', anim: 7 }, track())).toBe(7.5);
  });
});

describe('animations stop when their action ends', () => {
  const dance = (t: number, anim: number) => MachinimaDirector.runClip({ id: 'c', t, type: 'anim', anim }, { id: 'a', kind: 'actor', tag: 'dancer', clips: [] });
  const makeCreature = () => {
    const queue: any[] = [];
    (queue as any).addFront = (a: any) => queue.unshift(a);
    (queue as any).clearAction = (a: any) => { const i = queue.indexOf(a); if (i >= 0) queue.splice(i, 1); };
    const creature: any = {
      actionQueue: queue,
      animationState: { index: 0 },
      overlayAnimationState: { animationIndex: -1 },
      combatData: { combatState: false },
      setAnimationState: jest.fn((index: number) => { creature.animationState = { index }; }),
      stopOverlayAnimation: jest.fn(() => { creature.overlayAnimationState = { animationIndex: -1 }; }),
    };
    return creature;
  };

  beforeEach(() => {
    class ActionPlayAnimation { params: any[] = []; setParameter(i: number, _t: number, v: any) { this.params[i] = v; } }
    (GameState as any).ActionFactory = { ActionPlayAnimation };
    (GameState as any).GameObjectManager = { GetObjectByTag: (tag: string) => (tag === 'dancer' ? dancer : undefined) };
    dancer = makeCreature();
    MachinimaDirector.endClipAnims();
  });
  let dancer: any;

  it('puts a looping animation back to standing once the action is done', () => {
    dance(0, 16);
    const action = dancer.actionQueue[0];
    const playing = action.params[0];
    dancer.animationState = { index: playing };
    MachinimaDirector.update(0.016);
    expect(dancer.setAnimationState).not.toHaveBeenCalled();

    dancer.actionQueue.clearAction(action);
    MachinimaDirector.update(0.016);
    expect(dancer.animationState.index).not.toBe(playing);
    expect(dancer.setAnimationState).toHaveBeenCalledTimes(1);
  });

  it('leaves the object alone if something else has taken over', () => {
    dance(0, 16);
    dancer.animationState = { index: 12345 };
    dancer.actionQueue.length = 0;
    MachinimaDirector.update(0.016);
    expect(dancer.setAnimationState).not.toHaveBeenCalled();
  });

  it('stops at once when the take ends, clearing the action and an overlay', () => {
    dance(0, 5);
    const talk = dancer.actionQueue[0].params[0];
    dancer.overlayAnimationState = { animationIndex: talk };
    MachinimaDirector.endClipAnims();
    expect(dancer.actionQueue).toHaveLength(0);
    expect(dancer.stopOverlayAnimation).toHaveBeenCalled();
  });

  it('a second animation on the same object replaces the first', () => {
    dance(0, 16);
    dance(1, 105);
    expect(dancer.actionQueue).toHaveLength(1);
    expect(dancer.actionQueue[0].params[0]).not.toBe(16);
  });
});

describe('MachinimaDirector.seek', () => {
  afterEach(() => { MachinimaDirector.stop(); MachinimaDirector.sequence = null; MachinimaDirector.t = 0; });

  it('only moves the time when the game films it all, within its length', () => {
    MachinimaDirector.load(make({ shots: [shot(8, [], { camera: 'game' })] }));
    MachinimaDirector.seek(3);
    expect([MachinimaDirector.t, MachinimaDirector.state]).toEqual([3, 'idle']);
    MachinimaDirector.seek(20);
    expect(MachinimaDirector.t).toBe(8);
  });

  it('holds a sequence with a view of its own, also in a shot the game films', () => {
    MachinimaDirector.load(make({ shots: [shot(2, [key(0)]), shot(2, [], { camera: 'game' })] }));
    MachinimaDirector.seek(3);
    expect([MachinimaDirector.t, MachinimaDirector.state]).toEqual([3, 'scrub']);
  });

  it('lets clips be placed anywhere before there are shots', () => {
    MachinimaDirector.create('draft');
    MachinimaDirector.seek(6);
    MachinimaDirector.addClip('anim');
    expect(times(MachinimaDirector.sequence!)).toEqual([['anim', 6]]);
    expect(MachinimaDirector.status().duration).toBe(6);
  });
});
