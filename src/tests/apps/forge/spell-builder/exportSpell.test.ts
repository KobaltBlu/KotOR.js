/**
 * Putting a spell into the game: what an export does to the game's folders, and to what other mods have there.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@apps/forge/KotOR', () => jest.requireActual('../spell-designer/modelsOnly'));
jest.mock('@apps/forge/ProjectFileSystem', () => ({ ProjectFileSystem: {} }));
jest.mock('@apps/forge/combat-sim/ProjectTables', () => ({}));

import { TLKObject } from '@core/resource/TLKObject';
import { TwoDAObject } from '@core/resource/TwoDAObject';
import { cellOf } from '@apps/forge/combat-sim/powerTable';
import type { ExportFolder } from '@apps/forge/helpers/exportFolder';
import { planSpellExport, TEXT_BEFORE, writeSpellExport, type SpellExport } from '@apps/forge/spell-builder/exportSpell';
import { addLook, EMPTY_LOOK, readLook } from '@apps/forge/spell-builder/ownEffects';

const bytes = (text: string) => new TextEncoder().encode(text);
function tableOf(columns: string[], rows: Record<string, string>[]): TwoDAObject {
  const table = new TwoDAObject();
  table.columns = ['__rowlabel', ...columns];
  table.ColumnCount = columns.length;
  rows.forEach((row, i) => { table.rows[i] = { __index: i, __rowlabel: String(i), ...Object.fromEntries(columns.map((column) => [column, '****'])), ...row }; });
  table.RowCount = rows.length;
  table.CellCount = rows.length * columns.length;
  return table;
}
const EFFECT_COLUMNS = ['label', 'type_fd', 'orientwithground', 'imp_headcon_node', 'imp_impact_node', 'imp_root_m_node', 'imp_root_s_node', 'imp_root_l_node', 'imp_root_h_node', 'progfx_impact', 'progfx_duration', 'soundimpact', 'soundduration', 'shaketype', 'shakeduration', 'shakedelay'];
const effectTable = () => tableOf(EFFECT_COLUMNS, [{ label: 'VFX_NONE' }]);
const POWER_COLUMNS = ['label', 'name', 'spelldesc', 'impactscript', 'forcehostile', 'forcefriendly', 'forcepassive', 'prerequisites', 'masterspell'];
const CURE = { label: 'FORCE_POWER_CURE', name: '1', spelldesc: '2', impactscript: 'k_sp1_generic', forcefriendly: '0' };
const powerTable = (...more: Record<string, string>[]) => tableOf(POWER_COLUMNS, [CURE, ...more]);
const textOf = (...lines: string[]) => {
  const text = new TLKObject();
  for (const line of lines) text.updateString(text.appendString(), { Value: line });
  return text.toExportBuffer();
};
const GAME_TEXT = ['', 'Cure', 'Heals.'];

function folderOf(files: Record<string, Uint8Array>, log: string[] = [], name = 'Override'): ExportFolder & { files: Record<string, Uint8Array> } {
  return {
    name, files,
    list: async () => Object.keys(files),
    read: async (file) => files[file],
    write: async (file, data) => { log.push(file); files[file] = data; },
  };
}

describe('exporting a spell to the game', () => {
  let spell: SpellExport;
  let log: string[];
  let id: number;
  const gameOf = (more: Record<string, Uint8Array> = {}, override: Record<string, Uint8Array> = {}) => ({
    files: folderOf(override, log),
    game: folderOf({ 'chitin.key': bytes(''), 'swkotor.exe': bytes(''), 'dialog.tlk': textOf(...GAME_TEXT), ...more }, log, 'swkotor'),
  });

  beforeEach(() => {
    log = [];
    const effects = effectTable();
    id = addLook(effects, { ...EMPTY_LOOK, name: 'Curse', feet: 'v_curse' });
    spell = {
      game: 'k1', script: 'ns_curse',
      // Which numbers it was compiled for can be read from it.
      compile: async (numbers) => bytes(JSON.stringify([...numbers])),
      files: [{ name: 'v_curse.mdl', bytes: bytes('model') }],
      effects: { table: effects, own: [{ id, name: 'Curse', model: 'v_curse' }] },
      power: { table: powerTable({ label: 'FORCE_POWER_NS_CURSE', name: '900', spelldesc: '901', impactscript: 'ns_curse', forcehostile: '3' }), row: 1, name: 'Puppet Curse', description: 'Hurts.' },
      ofGame: { effects: async () => effectTable(), powers: async () => powerTable(), text: (line) => GAME_TEXT[line] },
    };
  });

  it('puts everything where the game reads it, and the tables after what they name', async () => {
    const folder = gameOf();
    const plan = await planSpellExport(folder, spell);
    expect(log).toEqual([]);
    expect(plan).toMatchObject({ effects: [{ name: 'Curse', number: id, fate: 'adds' }], power: { row: 1, isUnnamed: false, missing: [] } });
    expect(await writeSpellExport(folder, plan)).toBe(6);
    expect(log).toEqual(['v_curse.mdl', 'visualeffects.2da', 'ns_curse.ncs', TEXT_BEFORE, 'dialog.tlk', 'spells.2da']);
    expect(Object.keys(folder.files.files).sort()).toEqual(['ns_curse.ncs', 'spells.2da', 'v_curse.mdl', 'visualeffects.2da']);

    const text = new TLKObject();
    text.loadFromBuffer(folder.game.files['dialog.tlk']);
    const powers = new TwoDAObject(folder.files.files['spells.2da']);
    expect(['name', 'spelldesc'].map((column) => text.GetStringById(Number(cellOf(powers, 1, column))))).toEqual(['Puppet Curse', 'Hurts.']);
    expect(GAME_TEXT.map((_, line) => text.GetStringById(line))).toEqual(GAME_TEXT);
    expect(folder.game.files[TEXT_BEFORE]).toEqual(textOf(...GAME_TEXT));
  });

  it('has nothing to do a second time, and keeps the first copy of the text', async () => {
    const folder = gameOf();
    await writeSpellExport(folder, await planSpellExport(folder, spell));
    expect(await writeSpellExport(folder, await planSpellExport(folder, spell))).toBe(0);
    spell.power = { ...spell.power!, name: 'Ichor Curse' };
    log.length = 0;
    await writeSpellExport(folder, await planSpellExport(folder, spell));
    expect(log).toEqual(['dialog.tlk', 'spells.2da']);
    expect(folder.game.files[TEXT_BEFORE]).toEqual(textOf(...GAME_TEXT));
    expect(new TwoDAObject(folder.files.files['spells.2da']).RowCount).toBe(2);
  });

  it('leaves what other mods have alone, and compiles for the number that is free', async () => {
    const theirEffects = effectTable();
    addLook(theirEffects, { ...EMPTY_LOOK, name: 'Theirs', feet: 'v_theirs' });
    const theirs = { label: 'FORCE_POWER_THEIRS', impactscript: 'theirs', forcehostile: '3' };
    const folder = gameOf({}, { 'VisualEffects.2DA': theirEffects.toExportBuffer(), 'Spells.2da': powerTable(theirs).toExportBuffer() });
    const plan = await planSpellExport(folder, spell);
    expect(plan.effects).toEqual([{ name: 'Curse', number: id + 1, fate: 'adds', moved: { from: id, takenBy: 'VFX_THEIRS' } }]);
    expect(plan.power).toMatchObject({ row: 2, from: 1 });
    await writeSpellExport(folder, plan);
    const { files } = folder.files;
    expect(new TextDecoder().decode(files['ns_curse.ncs'])).toBe(JSON.stringify([[id, id + 1]]));
    expect(readLook(new TwoDAObject(files['VisualEffects.2DA']), id)!.name).toBe('Theirs');
    const powers = new TwoDAObject(files['Spells.2da']);
    expect(cellOf(powers, 1, 'impactscript')).toBe('theirs');
    // Each has its own place on the level-up chart.
    expect([cellOf(powers, 1, 'forcehostile'), cellOf(powers, 2, 'forcehostile')]).toEqual(['3', '4']);
  });

  it('asks for the powers it needs first by the rows they have there', async () => {
    const first = { label: 'FORCE_POWER_FIRST', impactscript: 'first', forcehostile: '2' };
    const gone = { label: 'FORCE_POWER_GONE', impactscript: 'gone', forcehostile: '5' };
    const mine = { label: 'FORCE_POWER_NS_CURSE', impactscript: 'ns_curse', forcehostile: '3', prerequisites: '0_1_2' };
    spell.power = { ...spell.power!, table: powerTable(first, gone, mine), row: 3 };
    const folder = gameOf({}, { 'spells.2da': powerTable({ label: 'FORCE_POWER_THEIRS', impactscript: 'theirs' }, first).toExportBuffer() });
    const plan = await planSpellExport(folder, spell);
    expect(plan.power).toMatchObject({ row: 3, missing: ['FORCE_POWER_GONE'] });
    await writeSpellExport(folder, plan);
    expect(cellOf(new TwoDAObject(folder.files.files['spells.2da']), 3, 'prerequisites')).toBe('0_2');
  });

  it('says that a folder without the text leaves the name out, and keeps wording of the game itself', async () => {
    spell.power = { ...spell.power!, description: 'Heals.' };
    spell.power.table.rows[1].spelldesc = '2';
    const folder = { files: folderOf({}) };
    const plan = await planSpellExport(folder, spell);
    expect(plan.power!.isUnnamed).toBe(true);
    await writeSpellExport(folder, plan);
    const powers = new TwoDAObject(folder.files.files['spells.2da']);
    expect([cellOf(powers, 1, 'name'), cellOf(powers, 1, 'spelldesc')]).toEqual(['', '2']);
  });

  it('keeps the name that is there when it can not write one', async () => {
    const folder = gameOf();
    await writeSpellExport(folder, await planSpellExport(folder, spell));
    const now = folder.files.files['spells.2da'];
    const plan = await planSpellExport({ files: folder.files }, spell);
    expect(plan.files.map(({ fate }) => fate)).toEqual(['same', 'same', 'same', 'same']);
    expect(plan.files.at(-1)!.bytes).toEqual(now);
  });

  it('takes no more than the script for a spell with no effects of its own and no power', async () => {
    const folder = gameOf();
    const plan = await planSpellExport(folder, { ...spell, files: [], effects: { ...spell.effects, own: [] }, power: undefined });
    expect(plan.files.map(({ name }) => name)).toEqual(['ns_curse.ncs']);
  });

  it('refuses the other game, a game with no Override folder, and a table it can not read', async () => {
    await expect(planSpellExport(gameOf({ 'swkotor2.exe': bytes('') }), spell)).rejects.toThrow('KotOR II');
    await expect(planSpellExport({ files: folderOf({ 'chitin.key': bytes('') }) }, spell)).rejects.toThrow('no Override folder');
    await expect(planSpellExport(gameOf({}, { 'spells.2da': bytes('not a table') }), spell)).rejects.toThrow();
  });
});
