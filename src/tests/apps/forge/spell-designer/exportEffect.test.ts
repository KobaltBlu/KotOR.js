/**
 * Getting an effect into the game: what is wrong with it, its row in the table, and what an export does to a folder.
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@apps/forge/KotOR', () => jest.requireActual('./modelsOnly'));
jest.mock('@apps/forge/ProjectFileSystem', () => ({ ProjectFileSystem: {} }));
jest.mock('@apps/forge/combat-sim/ProjectTables', () => ({}));

import * as KotOR from '@apps/forge/KotOR';
import { TwoDAObject } from '@core/resource/TwoDAObject';
import { cellOf } from '@apps/forge/combat-sim/powerTable';
import { addLook, EMPTY_LOOK, readLook, writeLook } from '@apps/forge/spell-builder/ownEffects';
import { checkEffect } from '@apps/forge/spell-designer/checkEffect';
import { setKeys } from '@apps/forge/spell-designer/curves';
import { giveEffect, planExport, putEffect, TABLE, writeExport } from '@apps/forge/spell-designer/exportEffect';
import type { ExportFolder } from '@apps/forge/helpers/exportFolder';
import { addEmitter, addPart, emptyEffect, setRestValue } from '@apps/forge/spell-designer/parts';
import { ECLIPSE } from '@apps/forge/spell-designer/startEffect';

const { OdysseyModelControllerType: Values } = KotOR;
const K1 = KotOR.OdysseyModelEngine.K1;
const said = (model: KotOR.OdysseyModel, name = 'v_mine', facts = {}) => checkEffect(model, name, () => facts).map(({ says }) => says).join('\n');

const COLUMNS = ['label', 'type_fd', 'orientwithground', 'imp_headcon_node', 'imp_impact_node', 'imp_root_m_node', 'imp_root_s_node', 'imp_root_l_node', 'imp_root_h_node', 'progfx_impact', 'progfx_duration', 'soundimpact', 'soundduration', 'shaketype', 'shakeduration', 'shakedelay'];
function tableOf(extra: string[] = []): TwoDAObject {
  const table = new TwoDAObject();
  const columns = [...COLUMNS, ...extra];
  table.columns = ['__rowlabel', ...columns];
  table.ColumnCount = columns.length;
  table.rows = { 0: { __index: 0, __rowlabel: '0', ...Object.fromEntries(columns.map((column) => [column, '****'])), label: 'VFX_NONE' } };
  table.RowCount = 1;
  table.CellCount = columns.length;
  return table;
}
const reread = (table: TwoDAObject) => new TwoDAObject(table.toExportBuffer());

function folderOf(files: Record<string, Uint8Array> = {}): ExportFolder & { files: Record<string, Uint8Array>; written: string[] } {
  const written: string[] = [];
  return {
    name: 'Override', files, written,
    list: async () => Object.keys(files),
    read: async (name) => files[name],
    write: async (name, bytes) => { written.push(name); files[name] = bytes; },
  };
}
const bytes = (text: string) => new TextEncoder().encode(text);

describe('checking an effect', () => {
  it('finds nothing wrong with Eclipse', () => {
    expect(said(KotOR.parseOdysseyModelAscii(ECLIPSE.model), 'v_eclipse')).toBe('');
  });

  it('finds nothing wrong with parts as they are added', () => {
    const model = emptyEffect('v_mine', K1);
    for (const kind of ['stream', 'burst', 'light', 'point'] as const) addPart(model, model.rootNode, kind);
    expect(said(model)).toBe('');
  });

  it('says that an empty effect shows nothing', () => {
    expect(said(emptyEffect('v_mine', K1))).toContain('no parts');
  });

  it.each([
    ['BirthRate', 'No particles'],
    ['SizeStart,SizeMid,SizeEnd', 'size is 0'],
    ['AlphaStart,AlphaMid,AlphaEnd', 'opacity is 0'],
  ])('finds a part that never shows, by its %s', (types, reason) => {
    const model = emptyEffect('v_mine', K1);
    const node = addPart(model, model.rootNode, 'stream');
    for (const type of types.split(',')) setRestValue(node, Values[type as 'BirthRate'], [0]);
    expect(checkEffect(model, 'v_mine', () => ({}))).toEqual([{ part: node.name, says: expect.stringContaining(reason) }]);
    // An animation that brings it in is enough.
    for (const type of types.split(',')) setKeys(model, model.animations[0], node, Values[type as 'BirthRate'], [{ time: 0, values: [0] }, { time: 1, values: [1] }]);
    expect(said(model)).toBe('');
  });

  it('does not mind what stands still, nor models that are thrown at their own size', () => {
    const model = emptyEffect('v_mine', K1);
    model.animations.length = 0;
    addPart(model, model.rootNode, 'light');
    const emitter = addEmitter(model, model.rootNode, 'rocks', { updateMode: 'Fountain' }, { SizeStart: 0, SizeMid: 0, SizeEnd: 0 });
    expect(said(model)).toContain('size is 0');
    emitter.chunkResRef = 'fx_rock01';
    expect(said(model)).toBe('');
  });

  it('finds a burst that nothing sets off', () => {
    const model = emptyEffect('v_mine', K1);
    addPart(model, model.rootNode, 'burst');
    model.animations[0].events = [];
    expect(said(model)).toContain('never goes off');
  });

  it('finds what the original games would not draw', () => {
    const model = emptyEffect('v_mine', K1);
    addEmitter(model, model.rootNode, 'sparks', { updateMode: 'Fountain' }).chunkResRef = 'NULL';
    expect(said(model)).toContain('not in the original games');
  });

  it('finds names that are too long, and pictures that are missing, loose or of a wrong size', () => {
    const model = emptyEffect('v_mine', K1);
    const emitter = addEmitter(model, model.rootNode, 'sparks', { updateMode: 'Fountain' });
    expect(said(model, 'v_a_name_of_seventeen')).toContain('too long');
    expect(said(model, 'v_mine', { isMissing: true })).toContain('neither the project nor the game');
    expect(said(model, 'v_mine', { isLoose: true })).toContain('your own Override');
    expect(said(model, 'v_mine', { badSize: { width: 300, height: 200 } })).toContain('300 by 200');
    emitter.textureResRef = 'fx_seventeen_long';
    expect(said(model)).toContain('fx_seventeen_long is too long');
  });
});

describe('the effect that shows a model', () => {
  it('is made once, and follows how the model plays', () => {
    const table = tableOf();
    const { id, isChanged } = giveEffect(table, 'v_frost_nova', 'chest', false, []);
    expect([id, isChanged]).toEqual([10000, true]);
    expect(readLook(table, id)).toMatchObject({ name: 'Frost Nova', chest: 'v_frost_nova', feet: '', lasts: false });
    expect(giveEffect(table, 'V_Frost_Nova', 'feet', false, [])).toEqual({ id, isChanged: false });
    expect(giveEffect(table, 'v_frost_nova', 'feet', true, [])).toEqual({ id, isChanged: true });
    expect(readLook(table, id)).toMatchObject({ chest: 'v_frost_nova', feet: '', lasts: true });
  });

  it('keeps its number in another table, and leaves the rest of that table alone', () => {
    const from = tableOf(['only_here']);
    const id = addLook(from, { ...EMPTY_LOOK, name: 'Mine', feet: 'v_mine' });
    const into = tableOf(['only_there']);
    into.rows[0].only_there = 'kept';
    expect(putEffect(into, from, id, 'v_mine')).toMatchObject({ number: id, fate: 'adds' });
    const saved = reread(into);
    expect(saved.RowCount).toBe(2);
    expect(cellOf(saved, 0, 'only_there')).toBe('kept');
    expect(readLook(saved, id)).toMatchObject({ name: 'Mine', feet: 'v_mine' });
    expect(putEffect(saved, from, id, 'v_mine')).toMatchObject({ number: id, fate: 'same' });
  });

  it('gets another number where someone has that one, and keeps to it', () => {
    const from = tableOf();
    const id = addLook(from, { ...EMPTY_LOOK, name: 'Mine', feet: 'v_mine' });
    const into = tableOf();
    addLook(into, { ...EMPTY_LOOK, name: 'Theirs', feet: 'v_theirs' });
    expect(putEffect(into, from, id, 'v_mine')).toEqual({ number: id + 1, fate: 'adds', takenBy: 'VFX_THEIRS' });
    const saved = reread(into);
    expect(readLook(saved, id)).toMatchObject({ name: 'Theirs', feet: 'v_theirs' });
    expect(putEffect(saved, from, id, 'v_mine')).toMatchObject({ number: id + 1, fate: 'same' });
    expect(saved.RowCount).toBe(3);
  });

  it('is not taken for another one of the project that shows the same model', () => {
    const from = tableOf();
    const first = addLook(from, { ...EMPTY_LOOK, name: 'First', feet: 'v_mine' });
    const second = addLook(from, { ...EMPTY_LOOK, name: 'Second', feet: 'v_mine', shake: 1 });
    const into = tableOf();
    putEffect(into, from, first, 'v_mine');
    expect(putEffect(into, from, second, 'v_mine')).toMatchObject({ number: second, fate: 'adds' });
    expect(readLook(into, first)!.name).toBe('First');
    expect(putEffect(into, from, second, 'v_mine')).toMatchObject({ number: second, fate: 'same' });
  });

  it('is known by its name when it has no model of its own', () => {
    const from = tableOf();
    const id = addLook(from, { ...EMPTY_LOOK, name: 'Quake', shake: 1 });
    const into = tableOf();
    addLook(into, { ...EMPTY_LOOK, name: 'Theirs' });
    expect(putEffect(into, from, id)).toMatchObject({ number: id + 1, fate: 'adds' });
    writeLook(from, id, { ...readLook(from, id)!, shake: 2 });
    expect(putEffect(into, from, id)).toMatchObject({ number: id + 1, fate: 'replaces' });
    expect(readLook(into, id)!.name).toBe('Theirs');
  });

  it('is not taken for another one of the same name', () => {
    const from = tableOf();
    const id = addLook(from, { ...EMPTY_LOOK, feet: 'v_mine' });
    const into = tableOf();
    addLook(into, { ...EMPTY_LOOK, feet: 'v_theirs' });
    expect(putEffect(into, from, id, 'v_mine').number).toBe(id + 1);
    expect(readLook(into, id)!.feet).toBe('v_theirs');
  });
});

describe('exporting', () => {
  const project = () => {
    const table = tableOf();
    return { table, id: addLook(table, { ...EMPTY_LOOK, name: 'Mine', feet: 'v_mine' }) };
  };
  const files = [{ name: 'fx_mine.tga', bytes: bytes('picture') }, { name: 'v_mine.mdx', bytes: bytes('mdx') }, { name: 'v_mine.mdl', bytes: bytes('mdl') }];

  it('writes nothing until told to, and the table last', async () => {
    const { table, id } = project();
    const folder = folderOf();
    const plan = await planExport(folder, files, table, id, 'v_mine');
    expect(folder.written).toEqual([]);
    expect(plan.files.map(({ fate }) => fate)).toEqual(['new', 'new', 'new', 'new']);
    expect(await writeExport(folder, plan)).toBe(4);
    expect(folder.written).toEqual(['fx_mine.tga', 'v_mine.mdx', 'v_mine.mdl', TABLE]);
    // A second time there is nothing to do.
    expect(await writeExport(folder, await planExport(folder, files, table, id, 'v_mine'))).toBe(0);
  });

  it('adds to the table that is there, and says which files it replaces', async () => {
    const { table, id } = project();
    const theirs = tableOf();
    addLook(theirs, { ...EMPTY_LOOK, name: 'Theirs', feet: 'v_theirs' });
    const folder = folderOf({ 'VisualEffects.2DA': theirs.toExportBuffer(), 'FX_Mine.tga': bytes('older'), 'other.tga': bytes('other') });
    const plan = await planExport(folder, files, table, id, 'v_mine');
    expect(plan).toMatchObject({ number: id + 1, moved: { from: id, takenBy: 'VFX_THEIRS' } });
    expect(plan.files.map(({ name, fate }) => [name, fate])).toEqual([['FX_Mine.tga', 'replaces'], ['v_mine.mdx', 'new'], ['v_mine.mdl', 'new'], ['VisualEffects.2DA', 'adds']]);
    await writeExport(folder, plan);
    const saved = new TwoDAObject(folder.files['VisualEffects.2DA']);
    expect(readLook(saved, id)!.name).toBe('Theirs');
    expect(readLook(saved, id + 1)!.feet).toBe('v_mine');
    expect(Object.keys(folder.files)).toHaveLength(5);
  });

  it('refuses the folder of the game itself, and a table it can not read', async () => {
    const { table, id } = project();
    await expect(planExport(folderOf({ 'chitin.key': bytes('') }), files, table, id, 'v_mine')).rejects.toThrow('Override folder');
    await expect(planExport(folderOf({ [TABLE]: bytes('not a table at all') }), files, table, id, 'v_mine')).rejects.toThrow();
  });
});
