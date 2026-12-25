import {
  clearCellsInRanges,
  cloneRow,
  collectRows,
  createEmptyRow,
  isCellSelected,
  makeSpanRange,
  pasteTsvAt,
  rangesToTsv,
  rebuildRows,
  selectionSummary,
  sortedRowOrder,
} from '@apps/forge/helpers/twoDAEditorOps';

function table(values: string[]): any {
  const rows: Record<number, any> = {};
  values.forEach((value, i) => {
    rows[i] = { __index: i, __rowlabel: String(i), label: value, note: `n${i}` };
  });
  return {
    columns: ['__rowlabel', 'label', 'note'],
    ColumnCount: 2,
    RowCount: values.length,
    CellCount: values.length * 2,
    rows,
  };
}

const COLS = ['__rowlabel', 'label', 'note'];

describe('2DA sorting is a view', () => {
  test('gives the order without moving any row', () => {
    const twoDA = table(['c', 'a', 'b']);
    const before = JSON.stringify(twoDA);
    expect(sortedRowOrder(twoDA, 'label', 'asc')).toEqual([1, 2, 0]);
    expect(sortedRowOrder(twoDA, 'label', 'desc')).toEqual([0, 2, 1]);
    expect(JSON.stringify(twoDA)).toBe(before);
  });

  test('sorts numbers as numbers', () => {
    expect(sortedRowOrder(table(['10', '9', '100']), 'label', 'asc')).toEqual([1, 0, 2]);
  });
});

describe('selecting in a sorted or filtered view', () => {
  const order = [3, 0, 2, 1];

  test('covers only the rows shown between the two ends', () => {
    const range = makeSpanRange(order, 3, 1, 0, 1);
    expect(isCellSelected([range], 3, 1)).toBe(true);
    expect(isCellSelected([range], 0, 1)).toBe(true);
    expect(isCellSelected([range], 1, 1)).toBe(false);
    expect(isCellSelected([range], 2, 1)).toBe(false);
    expect(selectionSummary([range])).toBe('2R × 1C');
  });

  test('copies in the order shown and clears nothing hidden', () => {
    const twoDA = table(['a', 'b', 'c', 'd']);
    const range = makeSpanRange(order, 2, 1, 3, 1);
    expect(rangesToTsv(twoDA, [range], COLS)).toBe('d\na\nc');
    clearCellsInRanges(twoDA, [range], COLS);
    expect([0, 1, 2, 3].map((i) => twoDA.rows[i].label)).toEqual(['****', 'b', '****', '****']);
  });

  test('pastes down the rows shown, then adds rows', () => {
    const twoDA = table(['a', 'b', 'c', 'd']);
    pasteTsvAt(twoDA, [['x'], ['y'], ['z']], 2, 1, COLS, order);
    expect([0, 1, 2, 3, 4].map((i) => twoDA.rows[i].label)).toEqual(['a', 'y', 'x', 'd', 'z']);
    expect(twoDA.RowCount).toBe(5);
  });

  test('a plain view still selects a plain block', () => {
    expect(makeSpanRange(null, 2, 2, 0, 1)).toEqual({ r0: 0, c0: 1, r1: 2, c1: 2 });
  });
});

describe('row labels when rows are added or removed', () => {
  const labels = (twoDA: any) => collectRows(twoDA).map((row) => row.__rowlabel);

  test('numbers follow their row and names stay', () => {
    const twoDA = table(['a', 'b', 'c', 'd']);
    twoDA.rows[1].__rowlabel = 'danm13';
    twoDA.rows[3].__rowlabel = '1001';

    const rows = collectRows(twoDA);
    rows.splice(1, 0, createEmptyRow(twoDA, 1));
    rebuildRows(twoDA, rows);
    expect(labels(twoDA)).toEqual(['0', '1', 'danm13', '3', '1001']);

    delete twoDA.rows[0];
    rebuildRows(twoDA, collectRows(twoDA));
    expect(labels(twoDA)).toEqual(['0', 'danm13', '2', '1001']);
    expect(collectRows(twoDA).map((row) => row.__index)).toEqual([0, 1, 2, 3]);
  });

  test('a copy of a named row takes its number, not the name', () => {
    const twoDA = table(['a', 'b']);
    twoDA.rows[0].__rowlabel = 'danm13';
    const rows = collectRows(twoDA);
    rows.splice(1, 0, cloneRow(rows[0], 1));
    rebuildRows(twoDA, rows);
    expect(labels(twoDA)).toEqual(['danm13', '1', '2']);
  });
});
