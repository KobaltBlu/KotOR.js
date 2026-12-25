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
