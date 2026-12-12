/**
 * Format readers/writers that sit on BinaryReader/BinaryWriter: Windows-1252 text,
 * data held in views into larger buffers, and truncated input.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { TLKStringFlags } from '@core/enums/resource/TLKStringFlags';
import { GFFField } from '@core/resource/GFFField';
import { TLKObject } from '@core/resource/TLKObject';
import { TLKString } from '@core/resource/TLKString';
import { TwoDAObject } from '@core/resource/TwoDAObject';

describe('TLK text', () => {
  it('round-trips Windows-1252 punctuation through export and load', () => {
    const tlk = new TLKObject();
    tlk.FileType = 'TLK ';
    tlk.FileVersion = 'V3.0';
    tlk.LanguageID = 0;
    const entry = TLKString.createEmpty();
    entry.Value = 'Don’t “panic”… — café €5';
    entry.flags = TLKStringFlags.TEXT_PRESENT;
    tlk.appendString(entry);

    const buf = tlk.toExportBuffer();
    expect(Array.from(buf)).toContain(0x92);

    for (const lazy of [false, true]) {
      const loaded = new TLKObject();
      loaded.loadFromBuffer(buf, { lazy });
      expect(loaded.GetStringById(0)).toBe(entry.Value);
    }
  });
});

describe('2DA', () => {
  const table = () => TwoDAObject.fromCSV('__rowlabel,label\n0,café\n1,don’t\n').toExportBuffer();

  it('round-trips Windows-1252 cell text', () => {
    const loaded = new TwoDAObject(table());
    expect(loaded.rows[0].label).toBe('café');
    expect(loaded.rows[1].label).toBe('don’t');
  });

  it('reads a table held in a view into a larger buffer', () => {
    const bytes = table();
    const parent = new Uint8Array(bytes.length + 10).fill(0x41);
    parent.set(bytes, 7);
    const loaded = new TwoDAObject(parent.subarray(7, 7 + bytes.length));
    expect(loaded.RowCount).toBe(2);
    expect(loaded.rows[1].label).toBe('don’t');
  });

  it('throws on a file truncated inside the row labels instead of hanging', () => {
    const bytes = table();
    // Header, column names, row count (4 bytes), then cut before the first row label's tab.
    const columnsEnd = bytes.indexOf(0, 9);
    const truncated = bytes.slice(0, columnsEnd + 1 + 4 + 1);
    expect(() => new TwoDAObject(truncated)).toThrow(/truncated/);
  });
});

describe('GFFField', () => {
  it('setData with a view reads the view, not the parent buffer', () => {
    const parent = new Uint8Array(16).fill(0xFF);
    parent.set([5, 0, 0, 0, 0, 0, 0, 0], 4);
    const field = new GFFField(GFFDataType.DWORD64, 'Value');
    field.setData(parent.subarray(4, 12));
    expect(field.getValue()).toBe(5n);
  });
});
