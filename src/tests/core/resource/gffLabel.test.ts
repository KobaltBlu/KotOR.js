/**
 * Field names are stored in 16 characters.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFStruct } from '@core/resource/GFFStruct';

describe('GFF field names', () => {
  it('finds a field read back from a file by its full name', () => {
    const struct = new GFFStruct(0);
    struct.addField(new GFFField(GFFDataType.INT, 'ItemPropertyInde')).setValue(4);
    expect(struct.getFieldByLabel('ItemPropertyIndex')?.getValue()).toBe(4);
    expect(struct.hasField('ItemPropertyIndex')).toBe(true);
  });

  it('keeps shorter names apart', () => {
    const struct = new GFFStruct(0);
    struct.addField(new GFFField(GFFDataType.INT, 'Item')).setValue(1);
    expect(struct.getFieldByLabel('ItemPropertyIndex')).toBeFalsy();
    expect(struct.hasField('ItemPropertyInde')).toBe(false);
  });
});
