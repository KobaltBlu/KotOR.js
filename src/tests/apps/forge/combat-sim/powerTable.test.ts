import { describe, expect, test } from '@jest/globals';
import { TwoDAObject } from '@core/resource/TwoDAObject';
import { addPower, cellOf, neededPowers, rowOfLabel, setCells, valuesIn } from '@apps/forge/combat-sim/powerTable';

function powers(): TwoDAObject {
  const table = new TwoDAObject();
  const columns = ['label', 'impactscript', 'forcehostile', 'forcefriendly', 'forcepriority', 'prerequisites', 'guardian'];
  const rows = [
    ['FORCE_CURE', 'k_all', '****', '0', '0', '****', '1'],
    ['FORCE_PUSH', 'k_all', '0', '****', '0', '****', '3'],
    ['FORCE_WAVE', 'k_all', '0', '****', '1', '1', '15'],
  ];
  table.columns = ['__index', '__rowlabel', ...columns];
  table.ColumnCount = columns.length;
  table.RowCount = rows.length;
  table.CellCount = rows.length * columns.length;
  rows.forEach((cells, i) => {
    table.rows[i] = { __index: i, __rowlabel: String(i), ...Object.fromEntries(columns.map((column, j) => [column, cells[j]])) };
  });
  return table;
}

describe('a new power', () => {
  test('goes last, and is still there after the table is written and read', () => {
    const table = powers();
    const row = addPower(table, 2, { label: 'FORCE_MINE', impactscript: 'mine' });
    expect(row).toBe(3);
    const read = new TwoDAObject(table.toExportBuffer());
    expect(read.RowCount).toBe(4);
    expect(rowOfLabel(read, 'FORCE_MINE')).toBe(3);
    expect(read.rows[3].__rowlabel).toBe('3');
    expect(cellOf(read, 3, 'impactscript')).toBe('mine');
    expect(cellOf(read, 2, 'impactscript')).toBe('k_all');
  });

  test('has a place of its own on the level-up chart and needs nothing first', () => {
    const table = powers();
    const row = addPower(table, 2, {});
    expect(cellOf(table, row, 'forcehostile')).toBe('1');
    expect(cellOf(table, row, 'forcefriendly')).toBe('');
    expect(cellOf(table, row, 'forcepriority')).toBe('0');
    expect(cellOf(table, row, 'prerequisites')).toBe('');
    expect(cellOf(table, row, 'guardian')).toBe('15');
    expect(cellOf(table, addPower(table, 0, {}), 'forcefriendly')).toBe('1');
  });

  test('can’t begin from one that is not there', () => {
    expect(() => addPower(powers(), 9, {})).toThrow('no power in row 9');
  });
});

test('an emptied cell is written blank, and columns the game lacks are left out', () => {
  const table = powers();
  setCells(table, 2, { prerequisites: '', sithlord: '4' });
  expect(table.rows[2].prerequisites).toBe('****');
  expect(table.rows[2]).not.toHaveProperty('sithlord');
  expect(valuesIn(table, 'guardian')).toEqual(['1', '15', '3']);
});

test('the powers one needs are read as numbers', () => {
  expect(neededPowers('23_24')).toEqual([23, 24]);
  expect(neededPowers('')).toEqual([]);
});
