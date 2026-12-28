import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import * as nodeFs from 'fs';
import * as os from 'os';
import * as path from 'path';

const root: any = {};
const closeCurrent = jest.fn(async () => true);
const saveSettings = jest.fn(async () => undefined);
const unlink = jest.fn(async (_path: string) => true);
let stored: any[] = [];
let imported: any = { ok: true };

let stat: any;
jest.mock('fs', () => {
  const real = jest.requireActual<typeof nodeFs>('fs');
  return { ...real, stat: (file: string, done: any) => (stat ?? real.stat)(file, done) };
});
jest.mock('@apps/forge/Project', () => ({
  Project: class {
    static closeCurrent = closeCurrent;
    settings: any = {};
    saveSettings = saveSettings;
    async open(){ return true; }
    hasModule(){ return false; }
  },
}));
jest.mock('@apps/forge/ProjectFileSystem', () => ({
  ProjectFileSystem: Object.assign(root, {
    clearDirectoryCache(){}, unlink, initializeProjectExplorer: async () => undefined,
  }),
}));
jest.mock('@apps/forge/virtual/VirtualProjectFolder', () => ({
  createOrOpenVirtualProjectFolder: async (name: string) => ({ handle: { name } }),
  listStoredVirtualProjectFolders: async () => stored,
  sanitizeVirtualProjectName: (name: string) => name.trim(),
}));
jest.mock('@apps/forge/helpers/importModuleArchive', () => ({ importModuleArchive: async () => imported }));
jest.mock('@apps/forge/module-editor/room/copyModuleRooms', () => ({}));

import { createForgeProject } from '@apps/forge/helpers/createForgeProject';
import { createForgeProjectFromModule } from '@apps/forge/helpers/createForgeProjectFromModule';

const missing = () => { throw Object.assign(new Error('missing'), { name: 'NotFoundError' }); };
const folder = (...files: string[]): any => ({
  name: 'folder',
  getDirectoryHandle: async (dir: string) => (files.some((file) => file.startsWith(`${dir}/`))
    ? { getFileHandle: async (file: string) => (files.includes(`${dir}/${file}`) ? {} : missing()) }
    : missing()),
});
const HELD = '.forge/settings.json';
const local = (directory: any): any => ({ name: 'New', game: 'KOTOR', storage: 'local', directory });

beforeEach(() => {
  jest.clearAllMocks();
  root.rootDirectoryHandle = root.rootDirectoryPath = 'before';
  stored = [];
  imported = { ok: true };
});

function expectUntouched(){
  expect(closeCurrent).not.toHaveBeenCalled();
  expect(saveSettings).not.toHaveBeenCalled();
  expect(unlink).not.toHaveBeenCalled();
  expect([root.rootDirectoryHandle, root.rootDirectoryPath]).toEqual(['before', 'before']);
}

describe('creating a project where one already is', () => {
  test('is refused for a folder, before the open project closes', async () => {
    await expect(createForgeProject(local({ handle: folder(HELD) }))).rejects.toThrow('already holds');
    expectUntouched();
  });

  test('is refused for a folder path', async () => {
    const dir = nodeFs.mkdtempSync(path.join(os.tmpdir(), 'forge-new-'));
    try{
      nodeFs.mkdirSync(path.join(dir, '.forge'));
      nodeFs.writeFileSync(path.join(dir, HELD), '{');
      await expect(createForgeProject(local({ path: dir }))).rejects.toThrow('already holds');
      expectUntouched();
      nodeFs.unlinkSync(path.join(dir, HELD));
      await createForgeProject(local({ path: dir }));
      expect(saveSettings).toHaveBeenCalledTimes(1);
    }finally{
      nodeFs.rmSync(dir, { recursive: true });
    }
  });

  test('is refused for a virtual project of the same name', async () => {
    stored = [{ name: 'new', handle: folder(HELD) }];
    await expect(createForgeProject({ name: 'New', game: 'KOTOR', storage: 'virtual' } as any)).rejects.toThrow('named "New"');
    expectUntouched();
  });

  test('is refused for an import, with the reason', async () => {
    const result = await createForgeProjectFromModule({ ...local({ handle: folder(HELD) }), buffer: new Uint8Array(1), filename: 'a.mod' });
    expect(result).toMatchObject({ ok: false, reason: expect.stringContaining('already holds') });
    expectUntouched();
  });

  test('is refused when the folder cannot be checked', async () => {
    const handle = { getDirectoryHandle: async () => { throw new Error('no permission'); } };
    await expect(createForgeProject(local({ handle }))).rejects.toThrow('no permission');
    expectUntouched();
  });
});

test('a folder with other files in it can still become a project', async () => {
  await createForgeProject(local({ handle: folder('.forge/other.json', 'maps/a.are') }));
  expect(saveSettings).toHaveBeenCalledTimes(1);
});

test('a failed import can be tried again in the same folder', async () => {
  imported = { ok: false, reason: 'bad archive' };
  const result = await createForgeProjectFromModule({ ...local({ handle: folder() }), buffer: new Uint8Array(1), filename: 'a.mod' });
  expect(result.reason).toBe('bad archive');
  expect(unlink).toHaveBeenCalledWith(HELD);
});

test('an empty folder becomes a project when the desktop app gives errors without a code', async () => {
  stat = jest.fn((file: string, done: any) => done(new Error(`ENOENT: no such file or directory, stat '${file}'`)));
  try{
    await createForgeProject(local({ path: 'C:\\mods\\new' }));
    expect(stat).toHaveBeenCalled();
    expect(root.rootDirectoryPath).toBe('C:\\mods\\new');
  }finally{
    stat = undefined;
  }
});
