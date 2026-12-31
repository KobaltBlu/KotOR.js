/**
 * @jest-environment node
 */
import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { TLKObject } from '@core/resource/TLKObject';
import { TwoDAObject } from '@core/resource/TwoDAObject';

const files = new Map<string, Uint8Array>();
const game: { powers?: TwoDAObject; text?: TLKObject; bytes: Uint8Array } = { bytes: new Uint8Array() };
jest.mock('@apps/forge/KotOR', () => ({
  TwoDAObject: jest.requireActual<any>('@core/resource/TwoDAObject').TwoDAObject,
  TLKObject: jest.requireActual<any>('@core/resource/TLKObject').TLKObject,
  TwoDAManager: { datatables: { get: () => game.powers } },
  TLKManager: { GetStringById: (row: number) => game.text!.TLKStrings[row] },
  GameFileSystem: { readFile: async () => game.bytes },
}));
jest.mock('@apps/forge/ProjectFileSystem', () => ({
  ProjectFileSystem: {
    locate: async (name: string) => [...files.keys()].find((path) => path.endsWith(name)),
    readFile: async (path: string) => files.get(path)!,
    mkdir: async () => true,
    writeFile: async (path: string, data: Uint8Array) => { files.set(path, data); return true; },
  },
}));
import { ProjectTables } from '@apps/forge/combat-sim/ProjectTables';

const words = (...lines: string[]) => {
  const text = new TLKObject();
  for (const line of lines) text.updateString(text.appendString(), { Value: line });
  return text;
};
const saved = () => {
  const text = new TLKObject();
  if (files.has('dialog.tlk')) text.loadFromBuffer(files.get('dialog.tlk')!);
  return { powers: new TwoDAObject(files.get('Override/spells.2da')!), lines: text.TLKStrings.map((line) => line.Value) };
};

beforeEach(() => {
  files.clear();
  const columns = ['label', 'name', 'spelldesc', 'impactscript', 'forcehostile', 'forcepriority', 'forcepoints'];
  const powers = new TwoDAObject();
  powers.columns = ['__index', '__rowlabel', ...columns];
  powers.ColumnCount = powers.CellCount = columns.length;
  powers.RowCount = 1;
  powers.rows[0] = { __index: 0, __rowlabel: '0', label: 'FORCE_PUSH', name: '0', spelldesc: '1', impactscript: 'k_all', forcehostile: '0', forcepriority: '0', forcepoints: '10' };
  game.powers = powers;
  game.text = words('Force Push', 'Pushes.');
  game.bytes = game.text.toExportBuffer();
});

describe('saving a power to the project', () => {
  test('adds a row and new lines of text, and leaves the game’s as they are', async () => {
    const row = await new ProjectTables().save({ like: 0, cells: { label: 'MINE', impactscript: 'mine' }, name: 'Storm', description: 'Hurts.' });
    expect(row).toBe(1);
    const { powers, lines } = saved();
    expect(powers.rows[1]).toMatchObject({ label: 'MINE', name: '2', spelldesc: '3', impactscript: 'mine', forcepoints: '10' });
    expect(lines).toEqual(['Force Push', 'Pushes.', 'Storm', 'Hurts.']);
    expect(game.powers!.RowCount).toBe(1);
  });

  test('renames one of its own in place, and gives one of the game’s a new line', async () => {
    const tables = new ProjectTables();
    await tables.save({ like: 0, cells: {}, name: 'Storm' });
    ({ powers: game.powers } = saved());
    game.text!.loadFromBuffer(files.get('dialog.tlk')!);
    await tables.save({ row: 1, cells: { forcepoints: '25' }, name: 'Storm Break' });
    expect(saved().lines).toEqual(['Force Push', 'Pushes.', 'Storm Break']);
    expect(saved().powers.rows[1].forcepoints).toBe('25');
    await tables.save({ row: 0, cells: {}, name: 'Shove' });
    expect(saved().lines).toEqual(['Force Push', 'Pushes.', 'Storm Break', 'Shove']);
    expect(saved().powers.rows[0].name).toBe('3');
  });

  test('makes no text file when only numbers change', async () => {
    await new ProjectTables().save({ row: 0, cells: { forcepoints: '12' }, name: 'Force Push' });
    expect([...files.keys()]).toEqual(['Override/spells.2da']);
  });

  test('writes nothing when a name has letters the game can’t show', async () => {
    await expect(new ProjectTables().save({ like: 0, cells: {}, name: '嵐' })).rejects.toThrow('no letters');
    expect(files.size).toBe(0);
  });
});
