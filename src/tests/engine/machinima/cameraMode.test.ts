/**
 * Machinima camera modes: who drives the camera while editing (player, fly
 * camera or sequence), and how the studio hands it between them.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Matrix4, Quaternion, Vector3 } from '@math';
import { ClientCameraMode } from '@engine/enums/engine/ClientCameraMode';
import { EngineMode } from '@engine/enums/engine/EngineMode';

const NAVIGATE = ClientCameraMode.NAVIGATE;

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    Mode: 0,
    State: 0,
    clientCameraMode: 0,
    currentCamera: undefined as any,
    camera: undefined as any,
    module: undefined as any,
  },
}));

jest.mock('@engine/render/FollowerCamera', () => {
  const { ClientCameraMode: Modes } = jest.requireActual('@engine/enums/engine/ClientCameraMode') as any;
  const { GameState: state } = jest.requireMock('@engine/runtime/GameState') as any;
  return {
    FollowerCamera: {
      beginNavigate: jest.fn(() => { state.clientCameraMode = Modes.NAVIGATE; }),
      endNavigate: jest.fn(() => { state.clientCameraMode = Modes.ON_A_STICK; }),
      placeNavigate: jest.fn(),
    },
  };
});

jest.mock('@engine/runtime/EngineModeController', () => {
  const { GameState: state } = jest.requireMock('@engine/runtime/GameState') as any;
  return { EngineModeController: { SetEngineMode: jest.fn((mode: number) => { state.Mode = mode; }) } };
});

import { GameState } from '@engine/runtime/GameState';
import { FollowerCamera } from '@engine/render/FollowerCamera';
import { key, make, shot, shotsOf } from './fixtures';
import { PerspectiveCamera } from '@gpu/scene/Camera';
import { newTransition, type TransitionType } from '@engine/machinima/transitions';
import { MachinimaDirector } from '@engine/machinima/MachinimaDirector';

const game = GameState as any;
const fly = FollowerCamera as any;

function loadShot(): void {
  MachinimaDirector.sequence = make({ shots: [shot(2, [key(0, 0), key(2, 4)])] });
}

beforeEach(() => {
  jest.clearAllMocks();
  game.Mode = EngineMode.INGAME;
  game.clientCameraMode = ClientCameraMode.ON_A_STICK;
  MachinimaDirector.state = 'idle';
  MachinimaDirector.sequence = null;
});

describe('MachinimaDirector.cameraMode', () => {
  it('is the player camera by default, fly while navigating, sequence while the director holds it', () => {
    expect(MachinimaDirector.cameraMode).toBe('player');
    game.clientCameraMode = NAVIGATE;
    expect(MachinimaDirector.cameraMode).toBe('fly');
    for (const state of ['scrub', 'preview', 'playing', 'countdown'] as const) {
      MachinimaDirector.state = state;
      expect(MachinimaDirector.cameraMode).toBe('sequence');
    }
  });

  it('is reported in the status', () => {
    game.clientCameraMode = NAVIGATE;
    expect(MachinimaDirector.status().cameraMode).toBe('fly');
  });
});

describe('MachinimaDirector.setCameraMode', () => {
  it('starts the fly camera and returns to the player camera', () => {
    expect(MachinimaDirector.setCameraMode('fly')).toBe(true);
    expect(fly.beginNavigate).toHaveBeenCalledWith(false);
    expect(MachinimaDirector.cameraMode).toBe('fly');

    expect(MachinimaDirector.setCameraMode('player')).toBe(true);
    expect(fly.endNavigate).toHaveBeenCalled();
    expect(MachinimaDirector.cameraMode).toBe('player');
  });

  it('leaves free look for the game mode before handing the camera over', () => {
    game.Mode = EngineMode.FREELOOK;
    MachinimaDirector.setCameraMode('player');
    expect(game.Mode).toBe(EngineMode.INGAME);
  });

  it('refuses to hold with no view of its own', () => {
    expect(MachinimaDirector.setCameraMode('sequence')).toBe(false);
    MachinimaDirector.sequence = make({ shots: [shot(3, [], { camera: 'game' })] });
    expect(MachinimaDirector.setCameraMode('sequence')).toBe(false);
  });

  it('changes nothing while a take or preview runs', () => {
    loadShot();
    for (const state of ['preview', 'playing', 'countdown'] as const) {
      MachinimaDirector.state = state;
      expect(MachinimaDirector.setCameraMode('fly')).toBe(false);
      expect(MachinimaDirector.setCameraMode('player')).toBe(false);
      expect(MachinimaDirector.setCameraMode('sequence')).toBe(false);
    }
    expect(fly.beginNavigate).not.toHaveBeenCalled();
    expect(fly.endNavigate).not.toHaveBeenCalled();
  });

  it('only moves the camera in the open world', () => {
    game.Mode = EngineMode.DIALOG;
    expect(MachinimaDirector.setCameraMode('fly')).toBe(false);
    game.Mode = EngineMode.GUI;
    expect(MachinimaDirector.setCameraMode('player')).toBe(false);
    expect(fly.beginNavigate).not.toHaveBeenCalled();
  });

  it('flies on from where the held camera was', () => {
    loadShot();
    MachinimaDirector.state = 'scrub';
    MachinimaDirector.camera.position.set(3, -2, 5);
    MachinimaDirector.camera.quaternion.copy(new Quaternion(0, 0, 0.3826834, 0.9238795));
    jest.spyOn(MachinimaDirector, 'release').mockImplementation(() => { MachinimaDirector.state = 'idle'; });

    expect(MachinimaDirector.setCameraMode('fly')).toBe(true);
    expect(MachinimaDirector.state).toBe('idle');
    expect(fly.beginNavigate).toHaveBeenCalled();
    const [pos, quat] = fly.placeNavigate.mock.calls[0] as [Vector3, Quaternion];
    expect(pos.toArray().map((n: number) => +n.toFixed(4))).toEqual([3, -2, 5]);
    expect(Math.abs(quat.z)).toBeCloseTo(0.3826834, 4);
  });

  it('holding the sequence ends the fly camera first', () => {
    loadShot();
    game.clientCameraMode = NAVIGATE;
    const scrub = jest.spyOn(MachinimaDirector, 'scrub').mockImplementation(() => { MachinimaDirector.state = 'scrub'; });
    expect(MachinimaDirector.setCameraMode('sequence', 1.5)).toBe(true);
    expect(fly.endNavigate).toHaveBeenCalled();
    expect(scrub).toHaveBeenCalledWith(1.5);
    expect(MachinimaDirector.cameraMode).toBe('sequence');
  });
});

describe('adding a key at the playhead', () => {
  const at = (x: number) => {
    game.currentCamera = {
      fov: 55,
      matrixWorld: new Matrix4().makeTranslation(x, 0, 2),
      updateMatrixWorld: () => {},
    };
  };
  const keys = (i = 0) => shotsOf(MachinimaDirector.sequence!)[i].keys;
  const keyTimes = (i = 0) => keys(i).map((k) => k.t);

  beforeEach(() => {
    loadShot();
    keys()[0].ease = 'in';
    MachinimaDirector.t = 0;
    at(9);
  });

  it('adds between keys at the playhead and moves the playhead to it', () => {
    MachinimaDirector.t = 1.25;
    const { key: added, replaced } = MachinimaDirector.addKeyAtPlayhead();
    expect([added.t, replaced]).toEqual([1.25, false]);
    expect(keyTimes()).toEqual([0, 1.25, 2]);
    expect(MachinimaDirector.t).toBe(1.25);
  });

  it('adds at a time picked on the timeline, wherever the playhead was', () => {
    expect(MachinimaDirector.addKeyAtPlayhead(0.75).key.t).toBe(0.75);
    expect(MachinimaDirector.t).toBe(0.75);
  });

  it('makes the last shot reach a key past its end', () => {
    MachinimaDirector.t = 3.5;
    MachinimaDirector.addKeyAtPlayhead();
    expect(keyTimes()).toEqual([0, 2, 3.5]);
    expect(MachinimaDirector.status().duration).toBe(3.5);
  });

  it('two keys in a row make a move that fills the shot', () => {
    MachinimaDirector.create();
    MachinimaDirector.t = 1.5;
    MachinimaDirector.addKeyAtPlayhead();
    expect([keyTimes(), MachinimaDirector.t, MachinimaDirector.status().duration]).toEqual([[0], 0, 3]);
    at(12);
    MachinimaDirector.addKeyAtPlayhead();
    expect([keyTimes(), MachinimaDirector.t]).toEqual([[0, 3], 3]);
    // On the shot's end it takes the new view.
    at(20);
    expect(MachinimaDirector.addKeyAtPlayhead().replaced).toBe(true);
    expect(keys().map((k) => k.pos[0])).toEqual([9, 20]);
  });

  it('keeps a key on a cut in the shot before it', () => {
    MachinimaDirector.addShotFromView(0);
    expect(MachinimaDirector.t).toBe(2);
    MachinimaDirector.addShotFromView(0, 4);
    MachinimaDirector.addKeyAtPlayhead();
    expect(shotsOf(MachinimaDirector.sequence!).map((s) => s.length)).toEqual([2, 4, 3]);
    expect([keyTimes(0), keyTimes(1), keyTimes(2)]).toEqual([[0, 2], [0, 4], [0]]);
    // Held just before the cut, where another key replaces that one.
    expect(MachinimaDirector.t).toBeLessThan(6);
    expect(MachinimaDirector.addKeyAtPlayhead().replaced).toBe(true);
    expect(keyTimes(1)).toEqual([0, 4]);
  });

  it('gives a picked key the view, and nothing else changes', () => {
    MachinimaDirector.updateKeyFromView(keys()[0].id);
    expect(keys()[0]).toMatchObject({ t: 0, ease: 'in', pos: [9, 0, 2] });
    expect(MachinimaDirector.undo()).toBe(true);
    expect(keys()[0].pos[0]).toBe(0);
  });

  it('on another key, replaces its view and keeps its easing', () => {
    const { key: added, replaced } = MachinimaDirector.addKeyAtPlayhead();
    expect(replaced).toBe(true);
    expect(keyTimes()).toEqual([0, 2]);
    expect(added).toMatchObject({ pos: [9, 0, 2], ease: 'in' });
  });

  it('adds a shot for the game to film, which takes no keys', () => {
    const id = MachinimaDirector.addShotFromView(undefined, 5, true);
    expect(shotsOf(MachinimaDirector.sequence!)[1]).toMatchObject({ id, camera: 'game', length: 5, keys: [] });
    expect(MachinimaDirector.t).toBe(2);
    expect(() => MachinimaDirector.addKeyAtPlayhead(3)).toThrow(/game films/);
    expect(MachinimaDirector.planPlayhead(3)).toBeNull();
  });
});

describe('the cameras an area has of its own', () => {
  const placed = (id: number, x: number) => {
    const at = new Vector3(x, 1, 2);
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
    return { cameraID: id, perspectiveCamera: { updateMatrixWorld: jest.fn(), matrixWorld: new Matrix4().compose(at, turn, new Vector3(1, 1, 1)), fov: 40 } };
  };

  beforeEach(() => { game.module = { area: { cameras: [placed(12, 5), placed(3, 7), placed(12, 99), { cameraID: 4 }] } }; });
  afterEach(() => { game.module = undefined; });

  it('are listed by id, the first of any that share one', () => {
    expect(MachinimaDirector.placedCameras().map(({ id, view }) => [id, view.pos, view.fov])).toEqual([[3, [7, 1, 2], 40], [12, [5, 1, 2], 40]]);
    expect(MachinimaDirector.placedCameras()[0].view.look).toEqual({ quat: [0, 0, 0.70711, 0.70711] });
    game.module = undefined;
    expect(MachinimaDirector.placedCameras()).toEqual([]);
  });

  it('start a shot with their view, whatever is on screen', () => {
    game.currentCamera = undefined;
    MachinimaDirector.create();
    const [{ view }] = MachinimaDirector.placedCameras();
    const id = MachinimaDirector.addShotFromView(undefined, undefined, false, view);
    expect(shotsOf(MachinimaDirector.sequence!)[0]).toMatchObject({ id, length: 3, keys: [{ t: 0, pos: [7, 1, 2], fov: 40 }] });
  });

  it('give a key their exact view, without the roll it had', () => {
    MachinimaDirector.sequence = make({ shots: [shot(3, [key(0, 0, { roll: 20, ease: 'in' })], { id: 'a' })] });
    const { id } = shotsOf(MachinimaDirector.sequence)[0].keys[0];
    const [, { view }] = MachinimaDirector.placedCameras();
    const changed = MachinimaDirector.updateKeyFromView(id, view);
    expect(changed).toMatchObject({ t: 0, ease: 'in', pos: [5, 1, 2], fov: 40 });
    expect(changed.roll).toBeUndefined();
  });
});

describe('a transition from a shot the game films', () => {
  const director = MachinimaDirector as any;
  /** A frame at `t`, with the game's camera at `x`: what a transition shows underneath. */
  const frame = (t: number, x: number) => {
    MachinimaDirector.t = t;
    game.currentCamera.position.set(x, 0, 2);
    director.rememberGameView();
    director.placeSecond();
    const { under } = MachinimaDirector.transitionNow() ?? {};
    return under && { x: under.camera.position.x, fov: under.camera.fov, still: under.still };
  };
  const film = (camera: 'game' | undefined, type: TransitionType = 'dissolve') => {
    MachinimaDirector.sequence = make({ shots: [shot(2, [], { id: 'a', camera: 'game' }), shot(3, [key(0, 50)], { id: 'b', camera, transition: newTransition(type) })] });
  };

  beforeEach(() => {
    director.gameViews = [];
    MachinimaDirector.state = 'preview';
    game.module = { area: {} };
    game.camera = game.currentCamera = new PerspectiveCamera(40);
  });
  afterEach(() => { game.module = game.camera = game.currentCamera = undefined; });

  it('holds the last view of the old shot, wherever the camera goes next', () => {
    film('game');
    expect([frame(1.9, 4), frame(1.99, 5)]).toEqual([undefined, undefined]);
    expect([frame(2.01, 9), frame(2.9, 12)]).toEqual(Array(2).fill({ x: 5, fov: 40, still: true }));
    expect(frame(3.1, 13)).toBeUndefined();
  });

  it('is the same into a shot of your own', () => {
    film(undefined);
    frame(1.99, 5);
    game.currentCamera = MachinimaDirector.camera;
    game.camera.position.set(30, 0, 2);
    expect(frame(2.5, 50)).toEqual({ x: 5, fov: 40, still: true });
  });

  it('is a cut when that shot was never seen, but still goes through a blur', () => {
    film('game');
    expect(frame(2.5, 9)).toBeUndefined();
    expect(MachinimaDirector.transitionNow()).toBeNull();
    director.gameViews = [];
    film('game', 'blur');
    frame(2.5, 9);
    expect(MachinimaDirector.transitionNow()).toMatchObject({ kind: 'blur', alone: true });
  });
});
