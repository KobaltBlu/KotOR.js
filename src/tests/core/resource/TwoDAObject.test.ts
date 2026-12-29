/**
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { TwoDAObject } from '@core/resource/TwoDAObject';

describe('TwoDAObject', () => {
  it('round-trips a minimal table via CSV export buffer', () => {
    const a = TwoDAObject.fromCSV('__rowlabel,label\n0,foo\n1,bar\n');
    expect(a.columns).toEqual(['__rowlabel', 'label']);
    expect(a.RowCount).toBe(2);
    expect(a.rows[0].label).toBe('foo');

    const buf = a.toExportBuffer();
    const b = new TwoDAObject(buf);
    expect(b.FileType).toBe('2DA ');
    expect(b.FileVersion).toBe('V2.b');
    expect(b.columns).toEqual(['__rowlabel', 'label']);
    expect(b.RowCount).toBe(2);
    expect(b.getRowByIndex(0).label).toBe('foo');
    expect(b.getByID(1).label).toBe('bar');
  });

  describe('tables whose names end in a null, as in global.rim', () => {
    const tabbed = TwoDAObject.fromCSV('__rowlabel,label,race\n0,foo,a\n1,bar,b\n').toExportBuffer();
    // The same table with a null after every column name and row label.
    const nulled = new Uint8Array(tabbed).map((byte) => byte === 9 ? 0 : byte);

    it('reads them like any other table, and writes the usual form', () => {
      const table = new TwoDAObject(nulled);
      expect(table.columns).toEqual(['__rowlabel', 'label', 'race']);
      expect(table.RowCount).toBe(2);
      expect(table.getRowByIndex(1)).toMatchObject({ __rowlabel: '1', label: 'bar', race: 'b' });
      expect(table.toExportBuffer()).toEqual(tabbed);
    });

    it.each([['tabs', tabbed], ['nulls', nulled]])('refuses one cut short (%s)', (_name, bytes) => {
      expect(() => new TwoDAObject(bytes.slice(0, 14))).toThrow('truncated');
      expect(() => new TwoDAObject(bytes.slice(0, 26))).toThrow();
    });
  });

  it('keeps row labels when written', () => {
    const table = TwoDAObject.fromCSV('__rowlabel,label\ndanm13,foo\n1001,bar\n');
    const read = new TwoDAObject(table.toExportBuffer());
    expect(read.getByID('danm13' as any).label).toBe('foo');
    expect(read.getRowByIndex(1)).toMatchObject({ __index: 1, __rowlabel: '1001', label: 'bar' });
  });

  it('writes each cell under its own column, whatever order the row holds them in', () => {
    const table = TwoDAObject.fromCSV('__rowlabel,label,7\n0,foo,x\n');
    table.rows[0] = { __index: 0, 7: 'x', label: 'foo', __rowlabel: '0' };
    expect(new TwoDAObject(table.toExportBuffer()).rows[0]).toMatchObject({ label: 'foo', 7: 'x' });
  });

  describe('CSV import', () => {
    it('numbers the rows when there is no row label column', () => {
      const table = TwoDAObject.fromCSV('label,race\nfoo,a\nbar\n');
      expect(table.columns).toEqual(['__rowlabel', 'label', 'race']);
      expect(table.rows[0]).toEqual({ __index: 0, __rowlabel: '0', label: 'foo', race: 'a' });
      expect(table.rows[1]).toEqual({ __index: 1, __rowlabel: '1', label: 'bar', race: '****' });
    });

    it.each([['blank', ',label'], ['marked by a spreadsheet', '\uFEFF__rowlabel,label']])(
      'takes labels from a first column whose heading is %s', (_name, header) => {
        const table = TwoDAObject.fromCSV(`${header}\ndanm13,foo\n`);
        expect(table.columns).toEqual(['__rowlabel', 'label']);
        expect(table.rows[0]).toEqual({ __index: 0, __rowlabel: 'danm13', label: 'foo' });
      });

    it('keeps a short line in its columns when there is no header', () => {
      const table = TwoDAObject.fromCSV('danm13,foo,a\ndanm14,bar\n', { hasHeader: false });
      expect(table.rows[1]).toEqual({ __index: 1, __rowlabel: 'danm14', Column1: 'bar', Column2: '****' });
    });
  });

  it('treats **** cells as null via cellParser', () => {
    expect(TwoDAObject.cellParser('****')).toBeNull();
    expect(TwoDAObject.cellParser('keep')).toBe('keep');
  });

  describe('normalizeValue boolean', () => {
    it('parses 2DA 0/1 strings correctly', () => {
      expect(TwoDAObject.normalizeValue('0', 'boolean', false)).toBe(false);
      expect(TwoDAObject.normalizeValue('1', 'boolean', false)).toBe(true);
    });

    it('parses numeric and boolean literals', () => {
      expect(TwoDAObject.normalizeValue(0, 'boolean', true)).toBe(false);
      expect(TwoDAObject.normalizeValue(1, 'boolean', false)).toBe(true);
      expect(TwoDAObject.normalizeValue(false, 'boolean', true)).toBe(false);
      expect(TwoDAObject.normalizeValue(true, 'boolean', false)).toBe(true);
    });

    it('parses true/false strings and **** / null / undefined as default', () => {
      expect(TwoDAObject.normalizeValue('false', 'boolean', true)).toBe(false);
      expect(TwoDAObject.normalizeValue('true', 'boolean', false)).toBe(true);
      expect(TwoDAObject.normalizeValue('****', 'boolean', false)).toBe(false);
      expect(TwoDAObject.normalizeValue('****', 'boolean', true)).toBe(true);
      expect(TwoDAObject.normalizeValue(null, 'boolean', false)).toBe(false);
      expect(TwoDAObject.normalizeValue(undefined, 'boolean', true)).toBe(true);
    });

    it('falls back to default for unrecognized values', () => {
      expect(TwoDAObject.normalizeValue('maybe', 'boolean', false)).toBe(false);
      expect(TwoDAObject.normalizeValue('maybe', 'boolean', true)).toBe(true);
    });
  });

  it('reads column names and row labels in any case, the first of two alike', () => {
    const bytes = TwoDAObject.fromCSV('__rowlabel,aaaaa,bbbbb,ccccc\n0,1,2,3\n1,4,5,6\n').toExportBuffer();
    // Same lengths, so the names can be changed in place.
    const rename = (from: string, to: string) => {
      const at = Buffer.from(bytes).indexOf(from);
      expect(at).toBeGreaterThan(0);
      bytes.set(Buffer.from(to), at);
    };
    rename('aaaaa', 'Label');
    rename('bbbbb', 'LABEL');
    rename('ccccc', 'Other');
    rename('0\t1\t', 'F\tB\t');
    const table = new TwoDAObject(bytes);
    expect(table.columns).toEqual(['__rowlabel', 'label', 'other']);
    expect(table.getByID('b')).toMatchObject({ label: '4', other: '6' });
    expect(table.getByID('F')).toMatchObject({ label: '1', other: '3' });
    // Written back the way the file spells them.
    expect(Buffer.from(table.toExportBuffer()).toString('latin1')).toContain('Label\tOther\t');
    expect(table.toCSV().split('\n')[0]).toBe('__rowlabel,Label,Other');
    table.columns[1] = 'Renamed';
    expect(Buffer.from(table.toExportBuffer()).toString('latin1')).toContain('Renamed\tOther\t');
  });

  it('reads whole numbers as far as they go', () => {
    expect(['1.7', '0x10', '0X10', '010', '-3', '12abc', '0xFFFFFFFF', 'abc', '****', '', null, undefined].map(TwoDAObject.readInteger))
      .toEqual([1, 16, 16, 8, -3, 12, -1, 0, 0, 0, 0, 0]);
  });
});
