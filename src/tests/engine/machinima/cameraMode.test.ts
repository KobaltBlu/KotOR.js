/**
 * Machinima camera modes: who drives the camera while editing (player, fly
 * camera or track), and how the studio hands it between them.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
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
import { MachinimaDirector } from '@engine/machinima/MachinimaDirector';

const game = GameState as any;
const fly = FollowerCamera as any;

function trackWithKeys(): void {
  MachinimaDirector.track = {
    version: 1,
    name: 'shot',
    cameraKeys: [
      { t: 0, pos: [0, 0, 2], look: { quat: [0, 0, 0, 1] } },
      { t: 2, pos: [4, 0, 2], look: { quat: [0, 0, 0, 1] } },
    ],
  } as any;
}

beforeEach(() => {
  jest.clearAllMocks();
  game.Mode = EngineMode.INGAME;
  game.clientCameraMode = ClientCameraMode.ON_A_STICK;
  MachinimaDirector.state = 'idle';
  MachinimaDirector.track = null;
});

describe('MachinimaDirector.cameraMode', () => {
  it('is the player camera by default, fly while navigating, track while the director holds it', () => {
    expect(MachinimaDirector.cameraMode).toBe('player');
    game.clientCameraMode = NAVIGATE;
    expect(MachinimaDirector.cameraMode).toBe('fly');
    for (const state of ['scrub', 'preview', 'playing', 'countdown'] as const) {
      MachinimaDirector.state = state;
      expect(MachinimaDirector.cameraMode).toBe('track');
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

  it('refuses a track hold with no keys', () => {
    expect(MachinimaDirector.setCameraMode('track')).toBe(false);
    MachinimaDirector.track = { version: 1, name: 'empty', cameraKeys: [] } as any;
    expect(MachinimaDirector.setCameraMode('track')).toBe(false);
  });

  it('changes nothing while a take or preview runs', () => {
    trackWithKeys();
    for (const state of ['preview', 'playing', 'countdown'] as const) {
      MachinimaDirector.state = state;
      expect(MachinimaDirector.setCameraMode('fly')).toBe(false);
      expect(MachinimaDirector.setCameraMode('player')).toBe(false);
      expect(MachinimaDirector.setCameraMode('track')).toBe(false);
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

  it('flies on from where the held track camera was', () => {
    trackWithKeys();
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

  it('a track hold ends the fly camera first', () => {
    trackWithKeys();
    game.clientCameraMode = NAVIGATE;
    const scrub = jest.spyOn(MachinimaDirector, 'scrub').mockImplementation(() => { MachinimaDirector.state = 'scrub'; });
    expect(MachinimaDirector.setCameraMode('track', 1.5)).toBe(true);
    expect(fly.endNavigate).toHaveBeenCalled();
    expect(scrub).toHaveBeenCalledWith(1.5);
    expect(MachinimaDirector.cameraMode).toBe('track');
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
  const times = () => MachinimaDirector.track!.cameraKeys.map((k) => k.t);

  beforeEach(() => {
    trackWithKeys();
    MachinimaDirector.track!.cameraKeys[0].ease = 'in';
    MachinimaDirector.t = 0;
    at(9);
  });

  it('adds between keys at the playhead and moves the playhead to it', () => {
    MachinimaDirector.t = 1.25;
    const { key, replaced } = MachinimaDirector.addKeyAtPlayhead();
    expect(replaced).toBe(false);
    expect(key.t).toBe(1.25);
    expect(times()).toEqual([0, 1.25, 2]);
    expect(MachinimaDirector.t).toBe(1.25);
  });

  it('adds at a time picked on the timeline, wherever the playhead was', () => {
    const { key } = MachinimaDirector.addKeyAtPlayhead(0.75);
    expect(key.t).toBe(0.75);
    expect(times()).toEqual([0, 0.75, 2]);
    expect(MachinimaDirector.t).toBe(0.75);
  });

  it('makes the last shot reach a key past its end', () => {
    MachinimaDirector.t = 3.5;
    MachinimaDirector.addKeyAtPlayhead();
    expect(times()).toEqual([0, 2, 3.5]);
    expect(MachinimaDirector.status().duration).toBe(3.5);
  });

  it('two keys in a row make a move that fills the shot', () => {
    MachinimaDirector.track!.cameraKeys.length = 0;
    MachinimaDirector.addKeyAtPlayhead();
    expect([times(), MachinimaDirector.t, MachinimaDirector.status().duration]).toEqual([[0], 0, 3]);
    at(12);
    MachinimaDirector.addKeyAtPlayhead();
    expect([times(), MachinimaDirector.t]).toEqual([[0, 3], 3]);
    // On the shot's end it takes the new view.
    at(20);
    expect(MachinimaDirector.addKeyAtPlayhead().replaced).toBe(true);
    expect(MachinimaDirector.track!.cameraKeys.map((k) => k.pos[0])).toEqual([9, 20]);
  });

  it('keeps a key on a cut in the shot before it', () => {
    MachinimaDirector.addShotFromView(0);
    expect(MachinimaDirector.t).toBe(2);
    MachinimaDirector.addShotFromView(0, 4);
    MachinimaDirector.addKeyAtPlayhead();
    const { cameraKeys, shots } = MachinimaDirector.track!;
    expect(shots!.map((s) => s.length)).toEqual([2, 4, 3]);
    expect(cameraKeys.map((k) => [k.shot, k.t])).toEqual([[0, 0], [0, 2], [1, 2], [1, 6], [2, 6]]);
    // Held just before the cut, where another key replaces that one.
    expect(MachinimaDirector.t).toBeLessThan(6);
    expect(MachinimaDirector.addKeyAtPlayhead().replaced).toBe(true);
    expect(cameraKeys).toHaveLength(5);
  });

  it('gives a picked key the view, and nothing else changes', () => {
    MachinimaDirector.updateKeyFromView(0);
    expect(MachinimaDirector.track!.cameraKeys[0]).toMatchObject({ t: 0, ease: 'in', pos: [9, 0, 2] });
    expect(MachinimaDirector.undo()).toBe(true);
    expect(MachinimaDirector.track!.cameraKeys[0].pos[0]).not.toBe(9);
  });

  it('on another key, replaces its view and keeps its easing', () => {
    MachinimaDirector.t = 0;
    const { key, replaced } = MachinimaDirector.addKeyAtPlayhead();
    expect(replaced).toBe(true);
    expect(times()).toEqual([0, 2]);
    expect(key.pos[0]).toBe(9);
    expect(key.ease).toBe('in');
  });

  it('the first key of a new track starts its first shot, wherever the playhead is', () => {
    MachinimaDirector.track!.cameraKeys.length = 0;
    MachinimaDirector.t = 1.5;
    MachinimaDirector.addKeyAtPlayhead();
    expect([times(), MachinimaDirector.t]).toEqual([[0], 0]);
  });
});
