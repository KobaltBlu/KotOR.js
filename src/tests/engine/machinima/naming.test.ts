/**
 * Naming saved machinima tracks: renaming one in the library, and renaming
 * the loaded track, never leave a copy under the old name.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockIdb = new Map<string, unknown>();
jest.mock('idb-keyval', () => ({
  get: async (key: string) => structuredClone(mockIdb.get(key)),
  set: async (key: string, value: unknown) => { mockIdb.set(key, structuredClone(value)); },
}));
jest.mock('@engine/runtime/GameState', () => ({
  GameState: { Mode: 0, State: 0, clientCameraMode: 0, currentCamera: undefined as any, camera: undefined as any, module: undefined as any },
}));
jest.mock('@engine/render/FollowerCamera', () => ({
  FollowerCamera: { navigateBaseSpeed: 8, beginNavigate: jest.fn(), endNavigate: jest.fn(), placeNavigate: jest.fn() },
}));
jest.mock('@engine/runtime/EngineModeController', () => ({ EngineModeController: { SetEngineMode: jest.fn() } }));

import { MachinimaDirector } from '@engine/machinima/MachinimaDirector';

const track = (name: string) => ({ version: 1, name, cameraKeys: [{ t: 0, pos: [0, 0, 2], look: { quat: [0, 0, 0, 1] } }] }) as any;

beforeEach(() => {
  mockIdb.clear();
  MachinimaDirector.state = 'idle';
});

describe('saved track names', () => {
  it('a new or loaded track is not saved until it is', async () => {
    MachinimaDirector.create('Untitled');
    expect(MachinimaDirector.savedName).toBeNull();
    MachinimaDirector.load(track('preset'));
    expect(MachinimaDirector.savedName).toBeNull();
    await MachinimaDirector.save();
    expect(MachinimaDirector.savedName).toBe('preset');
  });

  it('renames a saved track, and the loaded one with it', async () => {
    MachinimaDirector.load(track('Untitled'));
    await MachinimaDirector.save();
    await MachinimaDirector.rename('Untitled', '  Bridge flyby ');
    expect(await MachinimaDirector.list()).toEqual(['Bridge flyby']);
    expect(MachinimaDirector.track!.name).toBe('Bridge flyby');
    expect(MachinimaDirector.savedName).toBe('Bridge flyby');
    expect((await MachinimaDirector.open('Bridge flyby')).name).toBe('Bridge flyby');
  });

  it('leaves the loaded track alone when another saved track is renamed', async () => {
    await MachinimaDirector.save(track('other'));
    MachinimaDirector.load(track('mine'));
    await MachinimaDirector.rename('other', 'renamed');
    expect(MachinimaDirector.track!.name).toBe('mine');
    expect(await MachinimaDirector.list()).toEqual(['renamed']);
  });

  it('refuses an empty or taken name', async () => {
    await MachinimaDirector.save(track('a'));
    await MachinimaDirector.save(track('b'));
    await expect(MachinimaDirector.rename('a', ' ')).rejects.toThrow('needs a name');
    await expect(MachinimaDirector.rename('a', 'b')).rejects.toThrow('already called "b"');
    expect(await MachinimaDirector.list()).toEqual(['a', 'b']);
  });

  it('naming the loaded track renames its saved copy, or only the track when unsaved', async () => {
    MachinimaDirector.load(track('Untitled'));
    await MachinimaDirector.renameTrack('First');
    expect(await MachinimaDirector.list()).toEqual([]);
    expect(MachinimaDirector.track!.name).toBe('First');

    await MachinimaDirector.save();
    await MachinimaDirector.renameTrack('Second');
    expect(await MachinimaDirector.list()).toEqual(['Second']);
    expect(MachinimaDirector.savedName).toBe('Second');
  });

  it('deleting the saved copy makes the loaded track unsaved again', async () => {
    MachinimaDirector.load(track('x'));
    await MachinimaDirector.save();
    await MachinimaDirector.remove('x');
    expect(MachinimaDirector.savedName).toBeNull();
  });
});
