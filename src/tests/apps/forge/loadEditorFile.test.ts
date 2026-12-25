import { beforeEach, describe, expect, jest, test } from '@jest/globals';

jest.mock('@apps/forge/managers/EditorTabManager', () => ({
  EditorTabManager: class { static id = 0; static GetNewTabID(){ return ++this.id; } },
}));
jest.mock('@apps/forge/states/ForgeState', () => ({ ForgeState: {} }));
jest.mock('@apps/forge/EditorFile', () => ({ EditorFile: class EditorFile {} }));
jest.mock('@apps/forge/KotOR', () => ({}));
jest.mock('@apps/forge/ForgeFileSystem', () => ({ supportedFileDialogTypes: [], supportedFilePickerTypes: [] }));

import { TabState } from '@apps/forge/states/tabs/TabState';

const alert = jest.fn();
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function openTab(){
  const tab: any = new TabState({} as any);
  const removeTab = jest.fn();
  tab.attach({ removeTab, triggerEventListener(){} });
  return { tab, removeTab };
}

const file = (contents: string): any => ({
  getFilename: () => 'a.2da',
  readFile: async () => ({ buffer: new TextEncoder().encode(contents) }),
});

beforeEach(() => {
  alert.mockClear();
  (window as any).alert = alert;
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('opening a file in an editor', () => {
  test('hands the file to the editor', async () => {
    const { tab, removeTab } = openTab();
    expect(await tab.loadEditorFile(file('2DA V2.b'), '2da', (r: any) => r.buffer.length)).toBe(8);
    expect(removeTab).not.toHaveBeenCalled();
  });

  test.each([
    ['throws', () => { throw new Error('bad row'); }],
    ['rejects', async () => { throw new Error('bad row'); }],
  ])('says so and closes the tab when the editor %s', async (_name, show) => {
    const { tab, removeTab } = openTab();
    void tab.loadEditorFile(file('2DA V2.b'), '2da', show);
    await settle();
    expect(alert).toHaveBeenCalledWith('a.2da could not be opened. bad row');
    expect(removeTab).toHaveBeenCalledWith(tab);
  });

  test('refuses another format before the editor sees it', async () => {
    const { tab, removeTab } = openTab();
    const show = jest.fn();
    void tab.loadEditorFile(file('GFF V3.2'), '2da', show);
    await settle();
    expect(show).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledWith(expect.stringContaining('GFF V3.2'));
    expect(removeTab).toHaveBeenCalledWith(tab);
  });

  test('lets an empty new file through', async () => {
    const { tab } = openTab();
    expect(await tab.loadEditorFile(file(''), '2da', () => 'shown')).toBe('shown');
  });
});
