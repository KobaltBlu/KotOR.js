import { beforeEach, describe, expect, jest, test } from '@jest/globals';

const disk = new Map<string, Uint8Array>();
let failOn: string | undefined;

jest.mock('@apps/forge/module-editor/vfs/ProjectVFS', () => {
  const vfs = {
    hasRoot: () => true,
    exists: async (path: string) => [...disk.keys()].some((key) => key === path || key.startsWith(`${path}/`)),
    readFile: async (path: string) => {
      const data = disk.get(path);
      if (!data) throw new Error(`missing ${path}`);
      return data;
    },
    writeFilesAtomic: async (files: { path: string; data: Uint8Array }[]) => {
      for (const file of files) {
        if (failOn && file.path.endsWith(failOn)) return false;
        disk.set(file.path, file.data);
      }
      return true;
    },
    readdir: async (dir: string) => [...disk.keys()].filter((key) => key.slice(0, key.lastIndexOf('/')) === dir),
    mkdir: async () => true,
    unlink: async (path: string) => disk.delete(path),
  };
  return { ProjectVFS: { shared: vfs } };
});

import { ModuleRecovery } from '@apps/forge/module-editor/recovery/ModuleRecovery';

const bytes = (...values: number[]) => new Uint8Array(values);
const snapshot = (n: number) => ({
  ifo: bytes(n), are: bytes(n, 1), git: bytes(n, 2), lyt: bytes(n, 3), vis: bytes(n, 4),
  pth: bytes(n, 5), map: bytes(n, 6),
  woks: { room_a: bytes(n, 7) },
  models: { room_a: { mdl: bytes(n, 8), mdx: bytes(n, 9) } },
});

beforeEach(() => { disk.clear(); failOn = undefined; });

describe('module recovery copies', () => {
  test('bring back every part of the module', async () => {
    await ModuleRecovery.saveSnapshot(snapshot(1), { area: 'm01aa', roomCopies: [['room_a', 'm01aa_01a']] });
    const copy = await ModuleRecovery.load('M01AA');
    expect(copy?.snapshot).toEqual(snapshot(1));
    expect(copy?.manifest.roomCopies).toEqual([['room_a', 'm01aa_01a']]);
  });

  test('a write that stops half way leaves the previous copy whole', async () => {
    await ModuleRecovery.saveSnapshot(snapshot(1), { area: 'm01aa' });
    failOn = 'area.git';
    expect(await ModuleRecovery.saveSnapshot(snapshot(2), { area: 'm01aa' })).toBe(false);
    expect((await ModuleRecovery.load('m01aa'))?.snapshot).toEqual(snapshot(1));
  });

  test('are not offered for another area, nor with a part missing', async () => {
    await ModuleRecovery.saveSnapshot(snapshot(1), { area: 'm01aa' });
    expect(await ModuleRecovery.load('m02aa')).toBeUndefined();
    disk.delete([...disk.keys()].find((key) => key.endsWith('room_a.wok'))!);
    expect(await ModuleRecovery.load('m01aa')).toBeUndefined();
  });

  test('copies from earlier versions are not offered', async () => {
    disk.set('.forge/recovery/manifest.json', new TextEncoder().encode('{"savedAt":1,"files":[]}'));
    expect(await ModuleRecovery.hasRecovery()).toBe(false);
  });

  test('clearing waits for a save still running and removes everything', async () => {
    disk.set('.forge/settings.json', bytes(1));
    disk.set('.forge/recovery/area.are', bytes(1));
    void ModuleRecovery.saveSnapshot(snapshot(1), { area: 'm01aa' });
    await ModuleRecovery.clear();
    expect([...disk.keys()]).toEqual(['.forge/settings.json']);
  });
});
