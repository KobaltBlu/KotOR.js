/**
 * The Spell Designer's own state: what is selected and silent goes along with what is done to the parts.
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@apps/forge/KotOR', () => jest.requireActual('./modelsOnly'));
jest.mock('@apps/forge/ProjectFileSystem', () => ({
  ProjectFileSystem: { mkdir: async () => true, locate: async (): Promise<undefined> => undefined, writeFile: async () => true, hasRoot: () => true },
}));
jest.mock('@apps/forge/combat-sim/ProjectTables', () => ({
  write: async (path: string, bytes: Uint8Array) => jest.requireMock<typeof import('@apps/forge/ProjectFileSystem')>('@apps/forge/ProjectFileSystem').ProjectFileSystem.writeFile(path, bytes),
  ProjectTables: class {},
}));
jest.mock('@apps/forge/components/tabs/tab-spell-designer/TabSpellDesigner', () => ({ TabSpellDesigner: (): null => null }));
jest.mock('@/KotOR', () => ({ ...jest.requireActual<object>('./modelsOnly') }));
jest.mock('@apps/forge/managers/EditorTabManager', () => ({ EditorTabManager: { GetNewTabID: () => 1 } }));
jest.mock('@apps/forge/states/ForgeState', () => ({ ForgeState: { hasGameData: false, addRecentFile: (): void => undefined, addEventListener: (): void => undefined, removeEventListener: (): void => undefined } }));
jest.mock('@apps/forge/spell-builder/shareStage', () => ({ openStage: async () => { throw new Error('There is no game here.'); }, leaveStage: (): void => undefined }));
jest.mock('@apps/forge/spell-builder/copyModel', () => ({}));
jest.mock('@apps/forge/spell-builder/loadLists', () => ({}));
jest.mock('@apps/forge/spell-builder/OwnCode', () => ({}));
jest.mock('@apps/forge/helpers/ForgeNWScriptCompile', () => ({}));

import * as KotOR from '@apps/forge/KotOR';
import { EditorFile } from '@apps/forge/EditorFile';
import { ECLIPSE } from '@apps/forge/spell-designer/startEffect';
import { TabSpellDesignerState } from '@apps/forge/states/tabs/TabSpellDesignerState';

async function open(): Promise<TabSpellDesignerState> {
  const tab = new TabSpellDesignerState({ editorFile: new EditorFile({ resref: 'v_eclipse', ext: 'mdl', buffer: new TextEncoder().encode(ECLIPSE.model) }) });
  for (let i = 0; i < 50 && !tab.odysseyModel; i++) await new Promise((done) => setTimeout(done, 10));
  return tab;
}
const names = (tab: TabSpellDesignerState) => tab.parts.map(({ node }) => node.name);
const partOf = (tab: TabSpellDesignerState, name: string) => tab.parts.find(({ node }) => node.name === name)!;

describe('the Spell Designer', () => {
  it('begins with nothing open, and nothing to save', async () => {
    const tab = new TabSpellDesignerState();
    expect(tab.odysseyModel).toBeUndefined();
    expect(tab.file.unsaved_changes).toBe(false);
    expect(await tab.save()).toBe(false);
  });

  it('keeps a part muted and selected through a new name, and undoes that', async () => {
    const tab = await open();
    tab.select('ecl_sparks');
    tab.toggleMuted('ecl_sparks');
    expect(tab.renameNode(tab.part!.node, 'embers')).toBeUndefined();
    expect(tab.selected).toBe('embers');
    expect(tab.isMuted('embers')).toBe(true);
    expect(tab.renameNode(tab.part!.node, 'ecl_ring')).toBeTruthy();
    tab.undo();
    expect(names(tab)).toContain('ecl_sparks');
    expect(names(tab)).not.toContain('embers');
  });

  it('shows only soloed parts, less the muted ones, which is no change to the file', async () => {
    const tab = await open();
    tab.file.unsaved_changes = false;
    tab.toggleSoloed('ecl_sparks');
    tab.toggleSoloed('ecl_ring');
    tab.toggleMuted('ecl_ring');
    expect(names(tab).filter((name) => !tab.isSilent(name))).toEqual(['ecl_sparks']);
    expect(tab.file.unsaved_changes).toBe(false);
    tab.showAll();
    expect(names(tab).some((name) => tab.isSilent(name))).toBe(false);
  });

  it('adds under the point that is selected, and selects what it added', async () => {
    const tab = await open();
    tab.select('ecl_path0');
    tab.addPart('stream');
    expect(tab.part).toMatchObject({ kind: 'stream', depth: 1 });
    expect(tab.part!.node.parent!.name).toBe('ecl_path0');
    // One that is no point has nothing under it.
    tab.addPart('light');
    expect(tab.part).toMatchObject({ kind: 'light', depth: 0 });
    expect(tab.file.unsaved_changes).toBe(true);
  });

  it('deletes a part with those under it, and brings them back', async () => {
    const tab = await open();
    const before = names(tab);
    tab.toggleSoloed('ecl_trail0');
    tab.select('ecl_path0');
    tab.deletePart(partOf(tab, 'ecl_path0'));
    expect(names(tab)).toEqual(before.filter((name) => !['ecl_path0', 'ecl_trail0', 'ecl_head0'].includes(name)));
    expect(tab.selected).toBeUndefined();
    // Nothing is left to solo, so the rest is shown.
    expect(tab.isSilent('ecl_ring')).toBe(false);
    tab.undo();
    expect(names(tab)).toEqual(before);
  });

  it('is saved whole, muted parts and all', async () => {
    const tab = await open();
    tab.modelFormat = 'binary';
    tab.toggleMuted('ecl_sparks');
    const { mdl, mdx } = await tab.getUnsavedFiles();
    const saved = KotOR.OdysseyModel.FromBuffers(mdl, mdx, { preserveSourceBinary: false });
    const keys = (model: KotOR.OdysseyModel) => KotOR.restKeys(model.nodes.get('ecl_sparks')!).length;
    expect(keys(saved)).toBe(keys(tab.odysseyModel));
    expect(saved.animations[0].nodes.find(({ name }) => name === 'ecl_sparks')!.controllers.has(KotOR.OdysseyModelControllerType.BirthRate)).toBe(true);
  });
});
