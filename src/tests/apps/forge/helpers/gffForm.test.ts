import { describe, expect, test } from '@jest/globals';
import { fitNumber, GffFormField, readGffField, writeGffField } from '@apps/forge/helpers/gffForm';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { CExoLocString } from '@core/resource/CExoLocString';
import { GFFObject } from '@core/resource/GFFObject';

const field = (path: string, type: GFFDataType, more: Partial<GffFormField> = {}): GffFormField =>
  ({ path, type, kind: 'number', label: path, info: '', ...more });
const reopen = (gff: GFFObject) => new GFFObject(gff.getExportBuffer()).RootNode;

describe('GFF form fields', () => {
  test('editing one field keeps a name from the talk table', () => {
    const gff = new GFFObject();
    gff.FileType = 'ARE ';
    gff.addCExoLocString(gff.RootNode, 'Name', new CExoLocString(39043));
    gff.addByte(gff.RootNode, 'SunFogOn', 0);
    writeGffField(gff.RootNode, field('SunFogOn', GFFDataType.BYTE, { kind: 'check' }), true);
    const root = reopen(gff);
    expect(root.getFieldByLabel('SunFogOn').getValue()).toBe(1);
    expect(root.getFieldByLabel('Name').getCExoLocString().getRESREF()).toBe(39043);
    expect(root.getFieldByLabel('Name').getCExoLocString().stringCount()).toBe(0);
    expect(root.getFields()).toHaveLength(2);
  });

  test('makes the structs on the way to a field the file lacks', () => {
    const gff = new GFFObject();
    gff.FileType = 'ARE ';
    const north = field('Map.NorthAxis', GFFDataType.INT);
    expect(readGffField(gff.RootNode, north)).toBeUndefined();
    writeGffField(gff.RootNode, north, 2);
    expect(readGffField(reopen(gff), north)).toBe(2);
  });

  test('one bit of a number changes alone', () => {
    const gff = new GFFObject();
    gff.FileType = 'ARE ';
    gff.addDWord(gff.RootNode, 'Flags', 6);
    writeGffField(gff.RootNode, field('Flags', GFFDataType.DWORD, { kind: 'check', bit: 1 }), true);
    writeGffField(gff.RootNode, field('Flags', GFFDataType.DWORD, { kind: 'check', bit: 4 }), false);
    expect(reopen(gff).getFieldByLabel('Flags').getValue()).toBe(3);
  });

  test('numbers are held to what the field can store', () => {
    expect(fitNumber(GFFDataType.BYTE, 300)).toBe(255);
    expect(fitNumber(GFFDataType.BYTE, -1)).toBe(0);
    expect(fitNumber(GFFDataType.INT, 2.9)).toBe(2);
    expect(fitNumber(GFFDataType.FLOAT, 2.9)).toBe(2.9);
    expect(fitNumber(GFFDataType.FLOAT, NaN)).toBe(0);
  });
});
