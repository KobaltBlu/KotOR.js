/**
 * The Spell Designer's own state: what is selected and silent goes along with what is done to the parts.
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@apps/forge/KotOR', () => jest.requireActual('./modelsOnly'));
jest.mock('@apps/forge/ProjectFileSystem', () => ({
  ProjectFileSystem: { mkdir: async () => true, locate: async (): Promise<undefined> => undefined, places: async () => new Map(), writeFile: async () => true, hasRoot: () => true },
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
import { timesOf } from '@apps/forge/spell-designer/layerSettings';
import { forgePieces } from '@apps/forge/spell-designer/pieces';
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

  it('pastes the part that was copied, by its new name too, and says so when it is gone', async () => {
    const tab = await open();
    expect(tab.copySelected()).toBe(false);
    expect(tab.paste()).toBe(false);
    tab.select('ecl_sparks');
    expect(tab.copySelected()).toBe(true);
    tab.renameNode(tab.part!.node, 'embers');
    const { length } = tab.parts;
    expect(tab.deselect()).toBe(true);
    expect(tab.removeSelected()).toBe(false);
    tab.paste();
    expect(tab.parts).toHaveLength(length + 1);
    expect(tab.part!.node.name).toMatch(/^embers./);
    tab.select('embers');
    expect(tab.removeSelected()).toBe(true);
    tab.paste();
    expect(tab.parts).toHaveLength(length);
    expect(tab.problem).toContain('embers');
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

  it('stays at the moment it was put at, or paused at', async () => {
    const tab = await open();
    const { length } = tab.animation!;
    expect([tab.held, tab.playhead]).toEqual([undefined, 0]);
    tab.seek(1.5);
    expect([tab.held, tab.playheadHere]).toEqual([1.5, 1.5]);
    tab.seek(99);
    expect(tab.playheadHere).toBe(length);
    tab.seek(-1);
    expect(tab.playheadHere).toBe(0);

    const stage = { isPlaying: true, paused: false, seconds: 0.7, setPaused(paused: boolean) { this.paused = paused; }, step() { this.seconds += 0.1; this.paused = true; } };
    const other = await open();
    other.stage = stage as never;
    expect(other.playhead).toBe(0.7);
    other.togglePause();
    expect([other.held, stage.paused]).toEqual([0.7, true]);
    other.step();
    expect(other.held).toBeCloseTo(0.8, 6);
    other.togglePause();
    expect([other.held, stage.paused]).toEqual([undefined, false]);
  });

  it('undoes one drag at a time, however soon the next came', async () => {
    const tab = await open();
    tab.select('ecl_sparks');
    const x = () => tab.part!.node.position.x;
    const before = x();
    for (const by of [1, 2]) tab.drop('Move', () => { tab.part!.node.position.x = by; }, tab.part!.node);
    tab.undo();
    expect(x()).toBe(1);
    tab.undo();
    expect(x()).toBe(before);
  });

  it('gives a copy of a part what the part does over time', async () => {
    const tab = await open();
    tab.select('ecl_sparks');
    const doneBy = (name: string) => tab.animation!.nodes.find((node) => node.name === name)!.controllers.get(KotOR.OdysseyModelControllerType.BirthRate)!.data.map(({ time, value }) => [time, value]);
    tab.duplicatePart(tab.part!);
    expect(tab.selected).not.toBe('ecl_sparks');
    expect(doneBy(tab.selected!)).toEqual(doneBy('ecl_sparks'));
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

  it('changes a layer as one step, which undo takes back with its settings', async () => {
    const tab = await open();
    const size = (): number => tab.odysseyModel.nodes.get('ecl_sparks')!.controllers.get(KotOR.OdysseyModelControllerType.SizeStart)!.data[0].value;
    const before = size();
    const { name } = tab.layers.find(({ type }) => type === 'spark')!;
    const layer = () => tab.layers.find((each) => each.name === name)!;
    const { length } = tab.parts;
    await tab.changeLayer(name, { size: 2 });
    expect(tab.problem).toBeUndefined();
    expect(size()).toBeCloseTo(before * 2, 5);
    expect(layer().settings).toEqual({ size: 2 });
    tab.undo();
    expect(size()).toBeCloseTo(before, 5);
    expect(tab.parts).toHaveLength(length);
    expect(layer().settings).toEqual({});
    tab.redo();
    expect(size()).toBeCloseTo(before * 2, 5);
    expect(layer().settings).toEqual({ size: 2 });
  });

  it('keeps a layer through new names of its parts, and takes what is changed about one as how it is', async () => {
    const tab = await open();
    const { name } = tab.layers.find(({ type }) => type === 'spark')!;
    const settings = () => tab.layers.find((each) => each.name === name)!.settings;
    await tab.changeLayer(name, { size: 2 });
    expect(tab.renameNode(partOf(tab, 'ecl_sparks').node, 'embers')).toBeUndefined();
    expect(settings()).toEqual({ size: 2 });
    const { node } = partOf(tab, 'embers');
    tab.editModel('value', 'Change size', () => { node.controllers.get(KotOR.OdysseyModelControllerType.SizeStart)!.data[0].value = 0.7; }, 'look', node);
    expect(settings()).toEqual({});
    tab.undo();
    expect(settings()).toEqual({ size: 2 });
  });

  it('puts a piece in where the playhead is, or in place of a layer, each as one step', async () => {
    const tab = await open();
    const piece = forgePieces(tab.odysseyModel.engine).find(({ name }) => name === 'Smoke')!;
    const before = tab.layers.map(({ name }) => name);
    tab.seek(1);
    tab.openGallery();
    await tab.addPiece(piece);
    expect([tab.problem, tab.picking]).toEqual([undefined, undefined]);
    expect(tab.layers.map(({ name }) => name)).toEqual([...before, 'Smoke']);
    expect(tab.selectedLayer).toBe('Smoke');
    expect(timesOf(tab.odysseyModel, tab.layer!)!.starts).toBeCloseTo(1);

    tab.openGallery(before[0]);
    await tab.addPiece(piece);
    expect(tab.layers.map(({ name }) => name)).toEqual(['Smoke 2', ...before.slice(1), 'Smoke']);
    tab.undo();
    tab.undo();
    expect(tab.layers.map(({ name }) => name)).toEqual(before);
  });

  it('shows a piece without putting it in, until it is added', async () => {
    const tab = await open();
    const count = tab.odysseyModel.nodes.size;
    tab.file.unsaved_changes = false;
    const [piece] = forgePieces(tab.odysseyModel.engine);
    tab.openGallery();
    tab.tryPiece(piece);
    await new Promise((done) => setTimeout(done, 300));
    expect(tab.tried).toBe(piece.key);
    expect(tab.odysseyModel.nodes.size).toBe(count);
    expect(tab.deselect()).toBe(true);
    expect([tab.picking, tab.tried, tab.file.unsaved_changes]).toEqual([undefined, undefined, false]);
  });

  it('pastes a layer into another effect', async () => {
    const [from, to] = [await open(), await open()];
    const spark = from.layers.find(({ type }) => type === 'spark')!.name;
    from.selectLayer(spark);
    expect(from.copySelected()).toBe(true);
    const { length } = to.layers;
    expect(to.paste()).toBe(true);
    await new Promise((done) => setTimeout(done, 50));
    expect(to.layers).toHaveLength(length + 1);
    expect(to.layer!.type).toBe('spark');
    expect(from.layers).toHaveLength(length);
  });

  it('goes from the parts of a layer back to it, and then to the whole effect', async () => {
    const tab = await open();
    const orbit = tab.layers.find(({ type }) => type === 'orbit')!;
    tab.openParts(orbit.name);
    expect(tab.shownParts.length).toBeLessThan(tab.parts.length);
    tab.select(tab.shownParts[0].node.name);
    expect(tab.deselect()).toBe(true);
    expect(tab.isInParts).toBe(true);
    tab.deselect();
    expect([tab.isInParts, tab.selectedLayer]).toEqual([false, orbit.name]);
    tab.deselect();
    expect(tab.selectedLayer).toBeUndefined();
    expect(tab.deselect()).toBe(false);
  });

  it('adds to the layer whose parts are shown', async () => {
    const tab = await open();
    const { name } = tab.layers.find(({ type }) => type === 'spark')!;
    const count = tab.layers.length;
    tab.openParts(name);
    tab.addPart('light');
    expect(tab.layers).toHaveLength(count);
    expect(tab.shownParts.map(({ kind }) => kind)).toContain('light');
  });
});
