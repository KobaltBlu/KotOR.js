/**
 * Files a mod may hold that the shipped games do not: text 2DAs, damaged
 * GFFs, doubled archive entries, over-long names and broken name tables.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { ERFObject } from '@core/resource/ERFObject';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { GFFStruct } from '@core/resource/GFFStruct';
import { LTRObject } from '@core/resource/LTRObject';
import { RIMObject } from '@core/resource/RIMObject';
import { ResourceTypes } from '@core/resource/ResourceTypes';
import { splitResourceFileName, toResRef } from '@core/resource/resourceNames';
import { TwoDAObject } from '@core/resource/TwoDAObject';

const bytes = (text: string) => new TextEncoder().encode(text);

describe('text 2DA', () => {
  it('reads names, quoted cells, empty cells and the default', () => {
    const table = new TwoDAObject(bytes('2DA V2.0\r\n\r\nDEFAULT: none\r\n   Label  Name\tCost\r\n0  one "two words" 5\r\n\r\n1  **** x\r\n'));
    expect(table.columns).toEqual(['__rowlabel', 'label', 'name', 'cost']);
    expect(table.RowCount).toBe(2);
    expect(table.rows[0]).toEqual({ __index: 0, __rowlabel: '0', label: 'one', name: 'two words', cost: '5' });
    expect(table.rows[1]).toEqual({ __index: 1, __rowlabel: '1', label: '****', name: 'x', cost: 'none' });
  });

  it('leaves missing cells empty without a default', () => {
    const table = new TwoDAObject(bytes('2DA V2.0\n\nA B\n0 1'));
    expect(table.rows[0].b).toBe('****');
  });

  it('takes no rows from another version', () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(new TwoDAObject(bytes('2DA V9.9\nA\n0 1')).RowCount).toBe(0);
    log.mockRestore();
  });
});

describe('damaged GFF', () => {
  const build = () => {
    const gff = new GFFObject();
    gff.FileType = 'UTC ';
    gff.RootNode = new GFFStruct(-1);
    gff.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, 'Tag', 'bastila'));
    gff.RootNode.addField(new GFFField(GFFDataType.BYTE, 'Race', 6));
    const list = new GFFField(GFFDataType.LIST, 'Items');
    for(const id of [1, 2]){
      const entry = new GFFStruct(id);
      entry.addField(new GFFField(GFFDataType.BYTE, 'Id', id));
      list.addChildStruct(entry);
    }
    gff.RootNode.addField(list);
    const data = gff.getExportBuffer();
    return { data, view: new DataView(data.buffer, data.byteOffset, data.byteLength) };
  };

  it('loses only the string that is too long', () => {
    const { data, view } = build();
    view.setUint32(view.getUint32(32, true), 5000, true);
    const gff = new GFFObject(data);
    expect(gff.RootNode.hasField('Tag')).toBe(false);
    expect(gff.getFieldByLabel('Race')?.getValue()).toBe(6);
  });

  it('loses only the list entry that points nowhere', () => {
    const { data, view } = build();
    view.setUint32(view.getUint32(48, true) + 4, 999, true);
    const gff = new GFFObject(data);
    expect(gff.getFieldByLabel('Items')?.getChildStructs().map((s) => s.getFieldByLabel('Id').getValue())).toEqual([2]);
    expect(gff.getFieldByLabel('Tag')?.getValue()).toBe('bastila');
  });

  it('loses only the field that points nowhere', () => {
    const { data, view } = build();
    view.setUint32(view.getUint32(40, true), 999, true);
    const gff = new GFFObject(data);
    expect(gff.RootNode.getFields().map((f) => f.label)).toEqual(['Race', 'Items']);
  });
});

describe('doubled archive entries', () => {
  it('uses the first copy in a RIM', () => {
    const rim = new RIMObject('test.rim');
    const entry = (offset: number): any => ({ resRef: 'a', resType: 1, resId: 0, unused: 0, offset, size: 1 });
    rim.addResource(entry(10));
    rim.addResource(entry(20));
    expect(rim.getResourceInfo('a', 1)?.offset).toBe(10);
  });

  it('uses the first copy in an ERF', async () => {
    const erf = new ERFObject();
    erf.header.fileType = 'MOD ';
    erf.header.fileVersion = 'V1.0';
    erf.addResource('aa', ResourceTypes.uti, bytes('1'));
    erf.addResource('ab', ResourceTypes.uti, bytes('2'));
    const data = erf.getExportBuffer();
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    data[view.getUint32(24, true) + 24 + 1] = 'a'.charCodeAt(0);
    const loaded = new ERFObject(data);
    await loaded.load();
    expect(loaded.keyList.map((k) => k.resRef)).toEqual(['aa', 'aa']);
    expect(await loaded.getResourceBufferByResRef('aa', ResourceTypes.uti)).toEqual(bytes('1'));
  });
});

describe('names', () => {
  it('are lower case and at most 16 characters', () => {
    expect(toResRef('A_Very_Long_Resource_Name')).toBe('a_very_long_reso');
    expect(splitResourceFileName('A_Very_Long_Resource_Name.UTI')).toEqual({ resRef: 'a_very_long_reso', ext: 'uti' });
  });

  it('end at the first dot of a file name', () => {
    expect(splitResourceFileName('wall.tga.bak')).toEqual({ resRef: 'wall', ext: 'tga' });
    expect(splitResourceFileName('noext')).toEqual({ resRef: '', ext: '' });
  });

  it('give types 8 and 3011 the names of the games', () => {
    expect(ResourceTypes.getKeyByValue(8)).toBe('mp3');
    expect(ResourceTypes.getKeyByValue(3011)).toBe('xbx');
  });
});

describe('name tables', () => {
  it('give an empty name when the header is wrong or data is missing', () => {
    expect(new LTRObject(bytes('LTR V1.0\x1c')).getName()).toBe('');
    expect(new LTRObject(new Uint8Array(400000)).getName()).toBe('');
  });
});
