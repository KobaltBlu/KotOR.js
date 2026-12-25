import { beforeEach, describe, expect, jest, test } from '@jest/globals';

jest.mock('@apps/forge/managers/EditorTabManager', () => ({
  EditorTabManager: class { static id = 0; static GetNewTabID(){ return ++this.id; } },
}));
jest.mock('@apps/forge/states/ForgeState', () => ({ ForgeState: { addRecentFile: jest.fn() } }));
jest.mock('@apps/forge/EditorFile', () => ({ EditorFile: class EditorFile {} }));
jest.mock('@apps/forge/KotOR', () => ({
  ApplicationProfile: { ENV: 1 },
  ApplicationEnvironment: { ELECTRON: 1, BROWSER: 0 },
}));
jest.mock('@apps/forge/ForgeFileSystem', () => ({ supportedFileDialogTypes: [], supportedFilePickerTypes: [] }));
const writeFile = jest.fn<(path: string, data: Uint8Array) => Promise<void>>();
jest.mock('fs', () => ({
  ...(jest.requireActual('fs') as object),
  promises: { writeFile: (path: string, data: Uint8Array) => writeFile(path, data) },
}));

import { TabState } from '@apps/forge/states/tabs/TabState';

function dirtyTab(answer: any){
  const file: any = {
    unsaved_changes: true,
    getPath: () => 'a.2da',
    getFilename: () => 'a.2da',
    retarget: jest.fn(),
    addEventListener(){}, removeEventListener(){},
  };
  const tab: any = new TabState({} as any);
  tab.file = file;
  tab.getExportBuffer = async () => new Uint8Array([1]);
  (globalThis as any).dialog = { showSaveDialog: async () => answer };
  (globalThis as any).alert = jest.fn();
  return { tab, file };
}

beforeEach(() => { writeFile.mockReset(); writeFile.mockResolvedValue(undefined); });

describe('Save As on the desktop', () => {
  test('cancelling leaves the file unsaved and where it was', async () => {
    const { tab, file } = dirtyTab({ canceled: true, filePath: '' });
    expect(await tab.saveAs()).toBe(false);
    expect(writeFile).not.toHaveBeenCalled();
    expect(file.retarget).not.toHaveBeenCalled();
    expect(file.unsaved_changes).toBe(true);
  });

  test('a write that fails says so and leaves the file unsaved', async () => {
    const { tab, file } = dirtyTab({ canceled: false, filePath: 'C:/mods/b.2da' });
    writeFile.mockRejectedValue(new Error('disk full'));
    expect(await tab.saveAs()).toBe(false);
    expect(file.retarget).not.toHaveBeenCalled();
    expect((globalThis as any).alert).toHaveBeenCalledWith(expect.stringContaining('disk full'));
  });

  test('a good save points the tab at the new file', async () => {
    const { tab, file } = dirtyTab({ canceled: false, filePath: 'C:/mods/b.2da' });
    expect(await tab.saveAs()).toBe(true);
    expect(file.retarget).toHaveBeenCalledWith(expect.objectContaining({ path: 'C:/mods/b.2da' }));
  });
});
