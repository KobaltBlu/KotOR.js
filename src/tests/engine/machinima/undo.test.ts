/**
 * Machinima undo: track edits step back and forward; drags and sliders undo
 * as one step; loading another track starts a fresh history.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { Mode: 0, State: 0, clientCameraMode: 0, currentCamera: undefined as any, camera: undefined as any, module: undefined as any },
}));

jest.mock('@engine/render/FollowerCamera', () => ({
  FollowerCamera: { navigateBaseSpeed: 8, beginNavigate: jest.fn(), endNavigate: jest.fn(), placeNavigate: jest.fn() },
}));

jest.mock('@engine/runtime/EngineModeController', () => ({ EngineModeController: { SetEngineMode: jest.fn() } }));

import { removeShot, splitShot } from '@engine/machinima/trackShots';
import { MachinimaDirector } from '@engine/machinima/MachinimaDirector';
import { FollowerCamera } from '@engine/render/FollowerCamera';

const key = (t: number) => ({ t, pos: [t, 0, 2] as [number, number, number], look: { quat: [0, 0, 0, 1] as [number, number, number, number] } });
const times = () => MachinimaDirector.track!.cameraKeys.map((k) => k.t);

beforeEach(() => {
  MachinimaDirector.state = 'idle';
  MachinimaDirector.load({ version: 1, name: 'shot', cameraKeys: [key(0), key(2)] } as any);
});

describe('MachinimaDirector undo', () => {
  it('starts with nothing to undo after a load', () => {
    expect(MachinimaDirector.status().canUndo).toBe(false);
    expect(MachinimaDirector.undo()).toBe(false);
  });

  it('undoes and redoes an edit', () => {
    MachinimaDirector.edit((t) => { t.cameraKeys.splice(1, 1); });
    expect(times()).toEqual([0]);
    expect(MachinimaDirector.status()).toMatchObject({ canUndo: true, canRedo: false });

    expect(MachinimaDirector.undo()).toBe(true);
    expect(times()).toEqual([0, 2]);
    expect(MachinimaDirector.status()).toMatchObject({ canUndo: false, canRedo: true });

    expect(MachinimaDirector.redo()).toBe(true);
    expect(times()).toEqual([0]);
  });

  it('a new edit drops what was undone', () => {
    MachinimaDirector.edit((t) => { t.name = 'a'; });
    MachinimaDirector.undo();
    MachinimaDirector.edit((t) => { t.name = 'b'; });
    expect(MachinimaDirector.status().canRedo).toBe(false);
  });

  it('a drag in one group undoes as one step', () => {
    for (const t of [2.2, 2.5, 3, 3.4]) MachinimaDirector.edit((tr) => { tr.cameraKeys[1].t = t; }, 'retime:1');
    expect(times()).toEqual([0, 3.4]);
    MachinimaDirector.undo();
    expect(times()).toEqual([0, 2]);
    expect(MachinimaDirector.status().canUndo).toBe(false);
  });

  it('edits in different groups undo separately', () => {
    MachinimaDirector.edit((tr) => { tr.cameraKeys[1].t = 3; }, 'retime:1');
    MachinimaDirector.edit((tr) => { tr.cameraKeys[0].fov = 40; }, 'key:0:fov');
    MachinimaDirector.undo();
    expect(MachinimaDirector.track!.cameraKeys[0].fov).toBeUndefined();
    expect(times()).toEqual([0, 3]);
  });

  it('a group merges only within a moment', () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1000);
    MachinimaDirector.edit((tr) => { tr.name = 'ab'; }, 'name');
    now.mockReturnValue(5000);
    MachinimaDirector.edit((tr) => { tr.name = 'abc'; }, 'name');
    MachinimaDirector.undo();
    expect(MachinimaDirector.track!.name).toBe('ab');
    now.mockRestore();
  });

  it('changes nothing while a take or preview runs', () => {
    MachinimaDirector.edit((t) => { t.name = 'changed'; });
    MachinimaDirector.state = 'preview';
    expect(MachinimaDirector.undo()).toBe(false);
    expect(MachinimaDirector.track!.name).toBe('changed');
  });

  it('loading another track clears the history', () => {
    MachinimaDirector.edit((t) => { t.name = 'changed'; });
    MachinimaDirector.load({ version: 1, name: 'other', cameraKeys: [key(0)] } as any);
    expect(MachinimaDirector.status()).toMatchObject({ canUndo: false, canRedo: false });
  });
});

describe('MachinimaDirector.flySpeed', () => {
  it('reads and sets the fly camera speed, kept in range', () => {
    MachinimaDirector.flySpeed = 20;
    expect((FollowerCamera as any).navigateBaseSpeed).toBe(20);
    MachinimaDirector.flySpeed = 100000;
    expect(MachinimaDirector.flySpeed).toBe(200);
    MachinimaDirector.flySpeed = NaN;
    expect(MachinimaDirector.flySpeed).toBe(200);
  });
});

describe('editing while the camera holds the track', () => {
  it('keeps the playhead inside the track when the last shot goes', () => {
    MachinimaDirector.state = 'scrub';
    MachinimaDirector.edit((t) => { splitShot(t, 1); });
    MachinimaDirector.t = 2;
    MachinimaDirector.edit((t) => { removeShot(t, 1); });
    expect(MachinimaDirector.t).toBe(1);
  });

  it('lets go of the camera when no key is left', () => {
    const release = jest.spyOn(MachinimaDirector, 'release').mockImplementation(() => { MachinimaDirector.state = 'idle'; });
    MachinimaDirector.state = 'scrub';
    MachinimaDirector.edit((t) => { t.cameraKeys.length = 0; });
    expect(release).toHaveBeenCalled();
    release.mockRestore();
  });
});
