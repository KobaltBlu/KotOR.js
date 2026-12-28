import { describe, expect, jest, test } from '@jest/globals';

jest.mock('@apps/forge/states/tabs', () => ({ TabGFFEditorState: class TabGFFEditorState {} }));
jest.mock('@apps/forge/EditorFile', () => ({ EditorFile: { revive: (file: unknown) => file } }));

import { EditorTabManager } from '@apps/forge/managers/EditorTabManager';

class FakeTab {
  static next = 1;
  id = FakeTab.next++;
  type = 'TabGFFEditorState';
  visible = false;
  keys = false;
  manager!: EditorTabManager;
  file: any;
  constructor(public name: string) {
    this.file = { toReferenceURI: () => `file:///${name}`, toStored: () => ({ name }) };
  }
  getResourceID() { return undefined as any; }
  getFile() { return this.file; }
  attach(manager: EditorTabManager) { this.manager = manager; }
  show() { this.manager.makeRoomFor(this as any); this.visible = true; this.manager.currentTab = this as any; this.takeKeys(); }
  hide() { this.visible = false; this.releaseKeys(); }
  takeKeys() { this.keys = true; }
  releaseKeys() { this.keys = false; }
  destroy() { this.hide(); }
}

const open = (...names: string[]) => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  const manager = new EditorTabManager();
  const tabs = names.map((name) => new FakeTab(name));
  tabs.forEach((tab) => manager.addTab(tab as any));
  const shown = () => tabs.filter((tab) => tab.visible).map((tab) => tab.name);
  const keys = () => tabs.filter((tab) => tab.keys).map((tab) => tab.name);
  return { manager, tabs: tabs as any[], shown, keys };
};

describe('two editors side by side', () => {
  test('shows two, and gives the keys to one', () => {
    const { manager, tabs, shown, keys } = open('a', 'b', 'c');
    manager.splitWith(tabs[2]);
    expect(shown()).toEqual(['b', 'c']);
    expect(keys()).toEqual(['c']);
    manager.focusOtherSide();
    expect(shown()).toEqual(['b', 'c']);
    expect(keys()).toEqual(['b']);
  });

  test('a tab chosen in the strip takes the main place', () => {
    const { manager, tabs, shown } = open('a', 'b', 'c');
    manager.splitWith(tabs[2]);
    tabs[0].show();
    expect(shown()).toEqual(['a', 'c']);
    expect(manager.sideTab).toBe(tabs[2]);
  });

  test('closing either one leaves a tab on screen with the keys', () => {
    for (const closing of [0, 1]) {
      const { manager, tabs, shown, keys } = open('a', 'b');
      manager.splitWith(tabs[1]);
      manager.removeTab(tabs[closing]);
      const left = closing ? 'a' : 'b';
      expect(shown()).toEqual([left]);
      expect(keys()).toEqual([left]);
      expect(manager.sideTab).toBeUndefined();
      expect(manager.currentTab).toBe(tabs[1 - closing]);
    }
  });

  test('closing the main one while working in the side one stays in the side one', () => {
    const { manager, tabs, shown, keys } = open('a', 'b', 'c');
    manager.splitWith(tabs[2]);
    manager.removeTab(tabs[1]);
    expect(shown()).toEqual(['a', 'c']);
    expect(keys()).toEqual(['c']);
  });

  test('goes back to one', () => {
    const { manager, tabs, shown } = open('a', 'b');
    manager.splitWith(tabs[1]);
    manager.focusOtherSide();
    manager.unsplit();
    expect(shown()).toEqual(['a']);
  });

  test('one tab can not be split', () => {
    const { manager, tabs, shown } = open('a');
    expect(manager.canSplit(tabs[0])).toBe(false);
    manager.splitWith(tabs[0]);
    expect(shown()).toEqual(['a']);
  });
});

describe('closed tabs', () => {
  test('come back last closed first', () => {
    const { manager, tabs } = open('a', 'b', 'c');
    manager.removeTab(tabs[0]);
    manager.removeTab(tabs[2]);
    const reopened: any[] = [];
    manager.restoreTabState = (state) => { reopened.push(state.file); return undefined; };
    manager.reopenClosed();
    manager.reopenClosed();
    expect(reopened).toEqual([{ name: 'c' }, { name: 'a' }]);
    expect(manager.canReopenClosed()).toBe(false);
  });

  test('of a closed project are forgotten, others are kept', () => {
    const { manager, tabs } = open('a', 'b', 'c');
    tabs.slice().forEach((tab) => manager.removeTab(tab));
    manager.forgetClosed((file: any) => file.name !== 'b');
    const reopened: any[] = [];
    manager.restoreTabState = (state) => { reopened.push(state.file); return undefined; };
    manager.reopenClosed();
    expect(reopened).toEqual([{ name: 'b' }]);
    expect(manager.canReopenClosed()).toBe(false);
  });

  test('closing the last tab leaves no current tab', () => {
    const { manager, tabs } = open('a');
    manager.removeTab(tabs[0]);
    expect(manager.currentTab).toBeUndefined();
  });
});
