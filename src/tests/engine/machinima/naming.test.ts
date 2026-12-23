/**
 * Naming saved machinima sequences: renaming one in the library, and renaming
 * the loaded sequence, never leave a copy under the old name.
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

import { make, shot } from './fixtures';
import { MachinimaDirector } from '@engine/machinima/MachinimaDirector';

const sequence = (name: string) => make({ name, shots: [shot(3)] });

beforeEach(() => {
  mockIdb.clear();
  MachinimaDirector.state = 'idle';
});

describe('saved sequence names', () => {
  it('a new or loaded sequence is not saved until it is', async () => {
    MachinimaDirector.create('Untitled');
    expect(MachinimaDirector.savedName).toBeNull();
    MachinimaDirector.load(sequence('preset'));
    expect(MachinimaDirector.savedName).toBeNull();
    await MachinimaDirector.save();
    expect(MachinimaDirector.savedName).toBe('preset');
  });

  it('renames a saved sequence, and the loaded one with it', async () => {
    MachinimaDirector.load(sequence('Untitled'));
    await MachinimaDirector.save();
    await MachinimaDirector.rename('Untitled', '  Bridge flyby ');
    expect(await MachinimaDirector.list()).toEqual(['Bridge flyby']);
    expect(MachinimaDirector.sequence!.name).toBe('Bridge flyby');
    expect(MachinimaDirector.savedName).toBe('Bridge flyby');
    expect((await MachinimaDirector.open('Bridge flyby')).name).toBe('Bridge flyby');
  });

  it('leaves the loaded sequence alone when another saved sequence is renamed', async () => {
    await MachinimaDirector.save(sequence('other'));
    MachinimaDirector.load(sequence('mine'));
    await MachinimaDirector.rename('other', 'renamed');
    expect(MachinimaDirector.sequence!.name).toBe('mine');
    expect(await MachinimaDirector.list()).toEqual(['renamed']);
  });

  it('refuses an empty or taken name', async () => {
    await MachinimaDirector.save(sequence('a'));
    await MachinimaDirector.save(sequence('b'));
    await expect(MachinimaDirector.rename('a', ' ')).rejects.toThrow('needs a name');
    await expect(MachinimaDirector.rename('a', 'b')).rejects.toThrow('already called "b"');
    expect(await MachinimaDirector.list()).toEqual(['a', 'b']);
  });

  it('naming the loaded sequence renames its saved copy, or only the sequence when unsaved', async () => {
    MachinimaDirector.load(sequence('Untitled'));
    await MachinimaDirector.renameSequence('First');
    expect(await MachinimaDirector.list()).toEqual([]);
    expect(MachinimaDirector.sequence!.name).toBe('First');

    await MachinimaDirector.save();
    await MachinimaDirector.renameSequence('Second');
    expect(await MachinimaDirector.list()).toEqual(['Second']);
    expect(MachinimaDirector.savedName).toBe('Second');
  });

  it('deleting the saved copy makes the loaded sequence unsaved again', async () => {
    MachinimaDirector.load(sequence('x'));
    await MachinimaDirector.save();
    await MachinimaDirector.remove('x');
    expect(MachinimaDirector.savedName).toBeNull();
  });
});
