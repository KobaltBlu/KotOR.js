import { describe, expect, jest, test } from '@jest/globals';

jest.mock('@apps/forge/EditorFile', () => ({ EditorFile: class EditorFile {} }));
jest.mock('@apps/forge/states/tabs', () => ({ TabState: class TabState {} }));

import { EditorTabManager } from '@apps/forge/managers/EditorTabManager';

let nextId = 0;

class FakeTab {
  id = ++nextId;
  singleInstance = false;
  shown = 0;
  constructor(private ref?: string){}
  getFile(){ return this.ref ? { toReferenceURI: () => this.ref } : undefined; }
  getResourceID(): number | undefined { return undefined; }
  attach(){}
  show(){ this.shown++; }
}
class OtherEditorTab extends FakeTab {}

const ref = 'bif://game.dir/data/models.bif?resref=c_bantha&restype=mdl';

describe('opening a file that is already open', () => {
  test('shows the open tab instead of adding a second one', () => {
    const manager = new EditorTabManager();
    const first = new FakeTab(ref);
    manager.addTab(first as any);
    const again = manager.addTab(new FakeTab(ref) as any);
    expect(manager.tabs).toHaveLength(1);
    expect(again).toBe(first);
    expect(first.shown).toBe(2);
  });

  test('another editor on the same file gets its own tab', () => {
    const manager = new EditorTabManager();
    manager.addTab(new FakeTab(ref) as any);
    manager.addTab(new OtherEditorTab(ref) as any);
    expect(manager.tabs).toHaveLength(2);
  });

  test('tabs without a file are never merged', () => {
    const manager = new EditorTabManager();
    manager.addTab(new FakeTab() as any);
    manager.addTab(new FakeTab() as any);
    expect(manager.tabs).toHaveLength(2);
  });
});
