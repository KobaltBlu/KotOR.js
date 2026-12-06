/**
 * Each on-screen key gets its own copy of the template button's struct.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFStruct } from '@core/resource/GFFStruct';
import { cloneGffStruct } from '@engine/gui/keyboard/cloneGffStruct';

function template(): GFFStruct {
  const root = new GFFStruct(3);
  root.addField(new GFFField(GFFDataType.CEXOSTRING, 'TAG', 'BTN_OK'));
  root.addField(new GFFField(GFFDataType.INT, 'ID', 0));
  const text = new GFFStruct();
  text.addField(new GFFField(GFFDataType.RESREF, 'FONT', 'dialogfont16x16'));
  text.addField(new GFFField(GFFDataType.VECTOR, 'COLOR', { x: 0, y: 0.5, z: 1 }));
  const field = new GFFField(GFFDataType.STRUCT, 'TEXT');
  field.addChildStruct(text);
  root.addField(field);
  return root;
}

describe('cloneGffStruct', () => {
  it('copies fields, nested structs and vectors', () => {
    const copy = cloneGffStruct(template());
    expect(copy.getType()).toBe(3);
    expect(copy.getFieldByLabel('TAG').getValue()).toBe('BTN_OK');
    const text = copy.getFieldByLabel('TEXT').getChildStructs()[0];
    expect(text.getFieldByLabel('FONT').getValue()).toBe('dialogfont16x16');
    expect(text.getFieldByLabel('COLOR').getVector()).toEqual({ x: 0, y: 0.5, z: 1 });
  });

  it('leaves the original alone when the copy changes', () => {
    const src = template();
    const copy = cloneGffStruct(src);
    copy.getFieldByLabel('TAG').setValue('VK_KEY0');
    copy.getFieldByLabel('TEXT').getChildStructs()[0].getFieldByLabel('FONT').setValue('x');
    expect(src.getFieldByLabel('TAG').getValue()).toBe('BTN_OK');
    expect(src.getFieldByLabel('TEXT').getChildStructs()[0].getFieldByLabel('FONT').getValue()).toBe('dialogfont16x16');
  });
});
