import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const stat = jest.fn();
jest.mock('fs', () => {
  const real = jest.requireActual('fs') as typeof import('fs');
  return { ...real, stat: (...args: [any, any]) => { stat(args[0]); return real.stat(...args); } };
});
jest.mock('@apps/forge/EditorFile', () => ({ EditorFile: class {} }));
jest.mock('@apps/forge/states/ForgeState', () => ({ ForgeState: {} }));
jest.mock('@apps/forge/states/tabs', () => ({ TabProjectExplorerState: {} }));

import { ApplicationEnvironment } from '@core/enums/ApplicationEnvironment';
import { ApplicationProfile } from '@core/utility/ApplicationProfile';
import { ProjectFileSystem } from '@apps/forge/ProjectFileSystem';

let folder: string;
beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-list-'));
  fs.mkdirSync(path.join(folder, 'scripts', 'deep'), { recursive: true });
  for (const name of ['a.utc', 'b.utc', 'c.utc', 'scripts/x.nss', 'scripts/deep/y.nss']) fs.writeFileSync(path.join(folder, name), '');
  ApplicationProfile.ENV = ApplicationEnvironment.ELECTRON;
  ProjectFileSystem.rootDirectoryPath = folder;
  stat.mockClear();
});
afterEach(() => { fs.rmSync(folder, { recursive: true }); });

const list = async (options: object) => (await ProjectFileSystem.readdir('', options)).map((file) => file.replace(/\\/g, '/')).sort();

test('lists a project folder without asking about every file', async () => {
  expect(await list({ recursive: true })).toEqual(['a.utc', 'b.utc', 'c.utc', 'scripts/deep/y.nss', 'scripts/x.nss']);
  // Once for the project folder and each folder in it.
  expect(stat).toHaveBeenCalledTimes(3);
  expect(await list({ recursive: true, list_dirs: true })).toEqual(['scripts', 'scripts/deep']);
  expect(await list({ recursive: false })).toEqual(['a.utc', 'b.utc', 'c.utc', 'scripts']);
});

test('follows a link to a folder', async () => {
  fs.symlinkSync(path.join(folder, 'scripts', 'deep'), path.join(folder, 'linked'), 'junction');
  expect(await list({ recursive: true })).toContain('linked/y.nss');
});

test('a name can change its capitals only', async () => {
  fs.writeFileSync(path.join(folder, 'a.utc'), 'guard');
  expect(await ProjectFileSystem.rename('a.utc', 'A.utc')).toBe(true);
  expect(await ProjectFileSystem.rename('scripts', 'Scripts')).toBe(true);
  expect(fs.readdirSync(folder).sort()).toEqual(['A.utc', 'Scripts', 'b.utc', 'c.utc']);
  expect(await ProjectFileSystem.rename('A.utc', 'A.utc')).toBe(false);
  expect(fs.readFileSync(path.join(folder, 'A.utc'), 'utf8')).toBe('guard');
});

test('and so can one in a browser folder, keeping what is in it', async () => {
  const { createMemoryVirtualProjectFolder } = await import('@apps/forge/virtual/VirtualProjectFolder');
  ApplicationProfile.ENV = ApplicationEnvironment.BROWSER;
  const { handle } = createMemoryVirtualProjectFolder('caps');
  ProjectFileSystem.rootDirectoryHandle = handle;
  try{
    const data = new Uint8Array([1, 2, 3]);
    expect(await ProjectFileSystem.writeFile('art/guard.utc', data)).toBe(true);
    expect(await ProjectFileSystem.rename('art/guard.utc', 'art/Guard.utc')).toBe(true);
    expect(await ProjectFileSystem.rename('art', 'Art')).toBe(true);
    expect(await list({ recursive: true })).toEqual(['Art/Guard.utc']);
    expect(await ProjectFileSystem.readFile('Art/Guard.utc')).toEqual(data);
  }finally{
    ProjectFileSystem.rootDirectoryHandle = undefined as any;
    ApplicationProfile.ENV = ApplicationEnvironment.ELECTRON;
  }
});

test('copies to another folder and tells which files are there already', async () => {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-copy-'));
  try {
    fs.writeFileSync(path.join(folder, 'scripts', 'x.nss'), 'mine');
    fs.mkdirSync(path.join(dest, 'scripts'));
    fs.writeFileSync(path.join(dest, 'scripts', 'x.nss'), 'theirs');
    expect(await ProjectFileSystem.alreadyIn({ path: dest })).toEqual(['scripts/x.nss']);
    expect(await ProjectFileSystem.copyToDirectory({ path: dest })).toBe(5);
    expect(fs.readFileSync(path.join(dest, 'scripts', 'x.nss'), 'utf8')).toBe('mine');
    expect(await ProjectFileSystem.alreadyIn({ path: dest })).toHaveLength(5);
    expect(await ProjectFileSystem.isRoot({ path: dest })).toBe(false);
    expect(await ProjectFileSystem.isRoot({ path: `${folder}${path.sep}` })).toBe(true);
  } finally {
    fs.rmSync(dest, { recursive: true });
  }
});

test('a folder that is gone is an error, not a new project', async () => {
  await expect(ProjectFileSystem.checkFolder({ path: folder })).resolves.toBeUndefined();
  await expect(ProjectFileSystem.checkFolder({ path: path.join(folder, 'gone') })).rejects.toThrow('not there any more');
  expect(fs.existsSync(path.join(folder, 'gone'))).toBe(false);
});

test('finds a file by name in any folder, but not a recovery copy', async () => {
  const put = (file: string) => {
    fs.mkdirSync(path.join(folder, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(folder, file), 'x');
  };
  put('rooms/Deck_01.wok');
  put('.forge/recovery/deck_02.wok');
  expect(await ProjectFileSystem.locate('deck_01.wok')).toBe('rooms/Deck_01.wok');
  expect(await ProjectFileSystem.placeFor('deck_01.wok')).toBe('rooms/Deck_01.wok');
  expect(await ProjectFileSystem.locate('deck_02.wok')).toBeUndefined();
  expect(await ProjectFileSystem.placeFor('deck_02.wok')).toBe('deck_02.wok');

  // One at the top goes first, and one taken away isn't found.
  await ProjectFileSystem.writeFile('deck_01.wok', new Uint8Array([1]));
  expect(await ProjectFileSystem.locate('deck_01.wok')).toBe('deck_01.wok');
  await ProjectFileSystem.unlink('deck_01.wok');
  await ProjectFileSystem.unlink('rooms/Deck_01.wok');
  expect(await ProjectFileSystem.locate('deck_01.wok')).toBeUndefined();
});
