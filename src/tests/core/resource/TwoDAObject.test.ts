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
  });

  it('reads whole numbers as far as they go', () => {
    expect(['1.7', '0x10', '0X10', '010', '-3', '12abc', '0xFFFFFFFF', 'abc', '****', '', null, undefined].map(TwoDAObject.readInteger))
      .toEqual([1, 16, 16, 8, -3, 12, -1, 0, 0, 0, 0, 0]);
  });
});
