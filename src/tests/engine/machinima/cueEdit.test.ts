/**
 * Adding and editing cues from the studio: every new cue starts out able to
 * play (or says what it still needs), and the director adds it for the
 * character where it stands.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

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
import { CUE_ANIMATIONS, CUE_INFO, cueSummary, defaultCue } from '@engine/machinima/cueEdit';
import { CUE_TYPES, cueProblems, validateTrack } from '@engine/machinima/MachinimaTrack';

describe('defaultCue', () => {
  it('names every cue type', () => {
    for (const type of CUE_TYPES) expect(CUE_INFO[type].label).toBeTruthy();
  });

  it('starts each cue ready to play, except those that need a name typed in', () => {
    const needInput = new Set(['script', 'attack', 'use']);
    for (const type of CUE_TYPES) {
      const problems = cueProblems(defaultCue(type, 1, { pos: [1, 2, 3], facing: 0.5 }));
      if (needInput.has(type)) expect(problems).toHaveLength(1);
      else expect({ type, problems }).toEqual({ type, problems: [] });
    }
  });

  it('places walk and move cues where the character stands', () => {
    expect(defaultCue('walkTo', 2.00004, { pos: [1.23456, 2, 3] })).toEqual({ t: 2, type: 'walkTo', tag: 'pc', pos: [1.235, 2, 3] });
    expect(defaultCue('move', 0, { pos: [0, 0, 0], facing: 1.234567 })).toMatchObject({ facing: 1.23457 });
    expect(defaultCue('face', -1)).toMatchObject({ t: 0, facing: 0 });
  });

  it('words what is missing for the cue form', () => {
    expect(cueProblems(defaultCue('script', 0))).toEqual(['script must be a script name']);
    expect(cueProblems({ t: 0, type: 'face', tag: 'pc' })).toEqual(['needs facing or toward']);
  });
});

describe('cue lists', () => {
  it('tells looping animations from once-off ones', () => {
    expect(CUE_ANIMATIONS.find((a) => a.id === 5)).toMatchObject({ name: 'Talk', loop: true });
    expect(CUE_ANIMATIONS.find((a) => a.id === 106)).toMatchObject({ name: 'Greeting', loop: false });
    expect(new Set(CUE_ANIMATIONS.map((a) => a.id)).size).toBe(CUE_ANIMATIONS.length);
  });

  it('sums a cue up in a few words', () => {
    expect(cueSummary({ t: 0, type: 'anim', tag: 'pc', anim: 106 })).toBe('pc \u00b7 Greeting');
    expect(cueSummary({ t: 0, type: 'attack', tag: 'pc', target: 'sith' })).toBe('pc \u2192 sith');
    expect(cueSummary({ t: 0, type: 'letterbox', aspect: null })).toBe('off');
  });
});

describe('MachinimaDirector.addCue', () => {
  beforeEach(() => {
    MachinimaDirector.state = 'idle';
    MachinimaDirector.load({ version: 1, name: 'shot', cameraKeys: [{ t: 0, pos: [0, 0, 2], look: { quat: [0, 0, 0, 1] } }], cues: [{ t: 1, type: 'fade', dir: 'out' }, { t: 3, type: 'fade', dir: 'in' }] } as any);
  });

  it('adds in time order, after cues at the same time, set up for the character', () => {
    expect(MachinimaDirector.addCue('move', 1)).toBe(1);
    expect(MachinimaDirector.addCue('anim', 1)).toBe(2);
    const cues = MachinimaDirector.track!.cues!;
    expect(cues.map((c) => c.type)).toEqual(['fade', 'move', 'anim', 'fade']);
    expect(cues[1]).toEqual({ t: 1, type: 'move', tag: 'pc', pos: [1.235, -4, 0.5], facing: 1.5 });
    expect(validateTrack(MachinimaDirector.track).errors).toEqual([]);
  });

  it('undoes as one step', () => {
    MachinimaDirector.addCue('flourish', 2);
    expect(MachinimaDirector.track!.cues).toHaveLength(3);
    MachinimaDirector.undo();
    expect(MachinimaDirector.track!.cues).toHaveLength(2);
  });

  it('starts a track when none is loaded', () => {
    MachinimaDirector.track = null;
    expect(MachinimaDirector.addCue('fade', 0.5)).toBe(0);
    expect(MachinimaDirector.track!.cues).toEqual([{ t: 0.5, type: 'fade', dir: 'out', duration: 1 }]);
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

describe('how long an animation cue plays', () => {
  const lengths: Record<number, number> = { 10040: 7.5 };
  const cue = { tag: 'dancer', anim: 7 };
  beforeEach(() => {
    const dancer = { getAnimationLength: (id: number) => lengths[id] ?? 0 };
    (GameState as any).GameObjectManager = { GetObjectByTag: (tag: string) => (tag === 'dancer' ? dancer : undefined) };
  });

  it('is one pass of the animation on whoever performs it', () => {
    expect(MachinimaDirector.animCueSeconds(cue)).toBe(7.5);
  });

  it('is shorter when played faster, and the hold when there is one', () => {
    expect(MachinimaDirector.animCueSeconds({ ...cue, speed: 2 })).toBe(3.75);
    expect(MachinimaDirector.animCueSeconds({ ...cue, duration: 2, speed: 2 })).toBe(2);
  });

  it('is unknown when the performer is not here or lacks the animation', () => {
    expect(MachinimaDirector.animCueSeconds({ ...cue, tag: 'nobody' })).toBeUndefined();
    expect(MachinimaDirector.animCueSeconds({ ...cue, anim: 8 })).toBeUndefined();
  });
});

describe('animation cues stop when their action ends', () => {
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
    MachinimaDirector.endCueAnims();
  });
  let dancer: any;

  it('puts a looping animation back to standing once the action is done', () => {
    MachinimaDirector.runCue({ t: 0, type: 'anim', tag: 'dancer', anim: 16 });
    const action = dancer.actionQueue[0];
    const dance = action.params[0];
    dancer.animationState = { index: dance };
    MachinimaDirector.update(0.016);
    expect(dancer.setAnimationState).not.toHaveBeenCalled();

    dancer.actionQueue.clearAction(action);
    MachinimaDirector.update(0.016);
    expect(dancer.animationState.index).not.toBe(dance);
    expect(dancer.setAnimationState).toHaveBeenCalledTimes(1);
  });

  it('leaves the object alone if something else has taken over', () => {
    MachinimaDirector.runCue({ t: 0, type: 'anim', tag: 'dancer', anim: 16 });
    dancer.animationState = { index: 12345 };
    dancer.actionQueue.length = 0;
    MachinimaDirector.update(0.016);
    expect(dancer.setAnimationState).not.toHaveBeenCalled();
  });

  it('stops at once when the take ends, clearing the action and an overlay', () => {
    MachinimaDirector.runCue({ t: 0, type: 'anim', tag: 'dancer', anim: 5 });
    const talk = dancer.actionQueue[0].params[0];
    dancer.overlayAnimationState = { animationIndex: talk };
    MachinimaDirector.endCueAnims();
    expect(dancer.actionQueue).toHaveLength(0);
    expect(dancer.stopOverlayAnimation).toHaveBeenCalled();
  });

  it('a second animation on the same object replaces the first', () => {
    MachinimaDirector.runCue({ t: 0, type: 'anim', tag: 'dancer', anim: 16 });
    MachinimaDirector.runCue({ t: 1, type: 'anim', tag: 'dancer', anim: 105 });
    expect(dancer.actionQueue).toHaveLength(1);
    expect(dancer.actionQueue[0].params[0]).not.toBe(16);
  });
});
