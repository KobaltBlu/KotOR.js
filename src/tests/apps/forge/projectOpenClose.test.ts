import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';

const folders: Record<string, Map<string, Uint8Array>> = {};
const fsMock: any = {
  rootDirectoryPath: undefined,
  rootDirectoryHandle: undefined,
  isVirtual: false,
  clearDirectoryCache(){},
  hasRoot(){ return !!fsMock.rootDirectoryPath; },
  files(){ return folders[fsMock.rootDirectoryPath]; },
  exists: async (p: string) => [...fsMock.files().keys()].some((k: string) => k === p || k.startsWith(`${p}/`)),
  mkdir: async () => true,
  readFile: async (p: string) => {
    const data = fsMock.files().get(p);
    if(!data) throw new Error(`missing ${p}`);
    return data;
  },
  writeFile: async (p: string, data: Uint8Array) => { fsMock.files().set(p, data); return true; },
  initializeProjectExplorer: async () => undefined,
};
const forgeState: any = {
  recovery: { offer: async () => ({ restored: [], others: [] }) },
  reopenCopies: () => undefined,
};

jest.mock('@apps/forge/ProjectFileSystem', () => ({ ProjectFileSystem: fsMock }));
jest.mock('@apps/forge/states/ForgeState', () => ({ ForgeState: forgeState }));
jest.mock('@apps/forge/EditorFile', () => ({ EditorFile: class EditorFile {} }));
jest.mock('@apps/forge/KotOR', () => ({
  ApplicationProfile: { ENV: 1 },
  ApplicationEnvironment: { ELECTRON: 1, BROWSER: 0 },
  GameEngineType: { KOTOR: 'KOTOR', TSL: 'TSL' },
}));
jest.mock('@apps/forge/states/tabs', () => ({
  TabModuleEditorState: class {},
  TabQuickStartState: class {},
  TabProjectExplorerState: { Resources: [] },
}));
jest.mock('@apps/forge/FileTypeManager', () => ({ FileTypeManager: {} }));
jest.mock('@apps/forge/RecentProject', () => ({ RecentProject: class {} }));
jest.mock('@apps/forge/helpers/openImportModuleWizard', () => ({}));
jest.mock('@apps/forge/helpers/exportProjectModule', () => ({}));
jest.mock('@apps/forge/helpers/ForgeNWScriptCompile', () => ({}));
const zip = { pack: async (): Promise<any> => ({ ok: false }) };
jest.mock('@apps/forge/helpers/projectZip', () => ({ packProjectZip: () => zip.pack() }));
jest.mock('@apps/forge/states/modal/ModalBulkNSSCompileResultsState', () => ({}));
jest.mock('@apps/forge/ForgeFileSystem', () => ({ ForgeFileSystem: {} }));
jest.mock('@apps/forge/module-editor/ForgeArea', () => ({ ForgeArea: class {} }));
jest.mock('@apps/forge/module-editor/ForgeModule', () => ({ ForgeModule: class {} }));
jest.mock('@apps/forge/module-editor/ForgeRoom', () => ({ ForgeRoom: class {} }));
jest.mock('@apps/forge/ForgeInitializer', () => ({ ForgeInitializer: { Ensure: async () => undefined } }));

import { Project } from '@apps/forge/Project';
import { isExporting } from '@apps/forge/helpers/runningExports';
import { createForgeProject } from '@apps/forge/helpers/createForgeProject';

const text = (value: string) => new TextEncoder().encode(value);
const read = (folder: string, file: string) => new TextDecoder().decode(folders[folder].get(file));
const SETTINGS = '.forge/settings.json';

let answer = true;
const confirm = jest.fn((_message: string) => answer);

function dirtyTab(){
  return { isClosable: true, file: { unsaved_changes: true }, remove: jest.fn() };
}

beforeEach(() => {
  folders.A = new Map([[SETTINGS, text('{"name":"A","open_files":[]}')]]);
  folders.B = new Map([[SETTINGS, text('{"name":"B","open_files":[]}')]]);
  Object.assign(forgeState, {
    project: undefined,
    tabManager: { tabs: [], getTabByType: () => undefined, addTab(){}, removeTab(){} },
    projectExplorerTab: { reload(){} },
    addRecentProject: async () => undefined,
  });
  answer = true;
  confirm.mockClear();
  (globalThis as any).confirm = confirm;
  (globalThis as any).alert = jest.fn();
  fsMock.rootDirectoryPath = undefined;
});

describe('opening a project while another is open', () => {
  test('closes the first and its tabs', async () => {
    expect(await Project.attachRootAndOpen({ path: 'A' })).toBe('opened');
    const tab = dirtyTab();
    forgeState.tabManager.tabs = [tab];
    expect(await Project.attachRootAndOpen({ path: 'B' })).toBe('opened');
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(tab.remove).toHaveBeenCalled();
    expect(forgeState.project.settings.name).toBe('B');
  });

  test('keeping the unsaved files leaves the first one open', async () => {
    await Project.attachRootAndOpen({ path: 'A' });
    forgeState.tabManager.tabs = [dirtyTab()];
    answer = false;
    expect(await Project.attachRootAndOpen({ path: 'B' })).toBe('stopped');
    expect(fsMock.rootDirectoryPath).toBe('A');
    expect(forgeState.project.settings.name).toBe('A');
    await expect(createForgeProject({
      name: 'C', game: 'KOTOR', storage: 'disk', directory: { path: 'B' },
    } as any)).rejects.toThrow('Close the current project');
    expect(fsMock.rootDirectoryPath).toBe('A');
    expect(read('B', SETTINGS)).toContain('"B"');
  });
});

describe('a damaged settings file', () => {
  const broken = '{"name":"A", "open_files": [';

  test('is left alone when the user says no', async () => {
    folders.A.set(SETTINGS, text(broken));
    answer = false;
    expect(await Project.attachRootAndOpen({ path: 'A' })).toBe('stopped');
    expect(read('A', SETTINGS)).toBe(broken);
    expect(folders.A.size).toBe(1);
    expect(forgeState.project).toBeUndefined();
    expect(fsMock.hasRoot()).toBe(false);
  });

  test('is kept beside the new one when the user says yes', async () => {
    folders.A.set(SETTINGS, text(broken));
    folders.A.set('.forge/settings.broken.json', text('older'));
    expect(await Project.attachRootAndOpen({ path: 'A' })).toBe('opened');
    expect(read('A', '.forge/settings.broken.json')).toBe('older');
    expect(read('A', '.forge/settings.broken2.json')).toBe(broken);
    expect(JSON.parse(read('A', SETTINGS)).open_files).toEqual([]);
  });

  test('counts as damaged when it is not an object', async () => {
    folders.A.set(SETTINGS, text('null'));
    answer = false;
    expect(await Project.attachRootAndOpen({ path: 'A' })).toBe('stopped');
    expect(read('A', SETTINGS)).toBe('null');
  });
});

test('settings of one project do not end up in the next', async () => {
  folders.A.set(SETTINGS, text('{"name":"A","game":"TSL","module_editor":{"open":true}}'));
  folders.B.set(SETTINGS, text('{"name":"B"}'));
  await Project.attachRootAndOpen({ path: 'A' });
  const first = forgeState.project.settings;
  await Project.attachRootAndOpen({ path: 'B' });
  expect(forgeState.project.settings).toMatchObject({ name: 'B', game: 'KOTOR', open_files: [], module_editor: { open: false } });
  expect(first.name).toBe('A');
});

describe('a project for the game Forge does not have open', () => {
  const { ApplicationProfile } = jest.requireMock('@apps/forge/KotOR') as any;
  beforeEach(() => {
    ApplicationProfile.GameKey = 'KOTOR';
    folders.B.set(SETTINGS, text('{"name":"B","game":"TSL","open_files":[]}'));
  });
  afterEach(() => { delete ApplicationProfile.GameKey; });

  test('is only opened when the user says so', async () => {
    answer = false;
    expect(await Project.attachRootAndOpen({ path: 'B' })).toBe('stopped');
    expect(confirm.mock.calls[0][0]).toContain('KotOR II project');
    expect(fsMock.hasRoot()).toBe(false);
    answer = true;
    expect(await Project.attachRootAndOpen({ path: 'B' })).toBe('opened');
  });

  test('is not asked about when the games match', async () => {
    expect(await Project.attachRootAndOpen({ path: 'A' })).toBe('opened');
    expect(confirm).not.toHaveBeenCalled();
  });
});

describe('closing during an export', () => {
  test('counts as exporting until the export ends, also when it fails', async () => {
    fsMock.rootDirectoryPath = 'A';
    fsMock.readdir = async () => [];
    Object.assign(forgeState, { loaderShow(){}, loaderHide(){} });
    for(const fails of [false, true]){
      let finish = () => undefined as void;
      zip.pack = () => new Promise((resolve, reject) => {
        finish = () => fails ? reject(new Error('disk')) : resolve({ ok: false, reason: 'stopped' });
      });
      expect(isExporting()).toBe(false);
      const running = new Project().exportAsZip().catch(() => false);
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(isExporting()).toBe(true);
      finish();
      expect(await running).toBe(false);
      expect(isExporting()).toBe(false);
    }
  });
});
