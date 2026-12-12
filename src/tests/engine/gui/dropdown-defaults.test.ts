/**
 * A drop-down's parts fall back to the game's option menu parts where its
 * .gui struct leaves them out, without writing anything into the struct.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFStruct } from '@core/resource/GFFStruct';
import { GUIControlType } from '@core/enums/gui/GUIControlType';
import { createGuiControlStruct } from '@engine/gui/guiControlSchema';
import { DROP_DOWN_DEFAULT_ROWS, isEmptyBorderNest, resolveDropDownChrome } from '@engine/gui/dropdown/dropDownDefaults';

function dropDown(): GFFStruct {
  return createGuiControlStruct({ type: GUIControlType.DropDown, tag: 'DD_TEST', width: 200, height: 28 });
}

function nest(struct: GFFStruct, label: string): GFFStruct {
  return struct.getFieldByLabel(label).getChildStructs()[0];
}

function set(struct: GFFStruct, label: string, value: unknown){
  struct.getFieldByLabel(label).setValue(value);
}

describe('resolveDropDownChrome', () => {
  it('gives K1 the boxline button border and its colours', () => {
    const c = resolveDropDownChrome(dropDown(), 'KOTOR');
    expect(c.border).toMatchObject({ corner: 'boxline1', edge: 'boxline2', dimension: 6, innerOffset: 9 });
    expect(c.highlight).toMatchObject({ corner: 'boxline3', edge: 'boxline4', dimension: 6, color: { r: 0.93, g: 1, b: 0.93 } });
    expect(c.text).toMatchObject({ font: 'dialogfont16x16', color: { r: 0, g: 0.659, b: 0.98 } });
    expect(c.scrollbar).toMatchObject({ arrow: 'uparrow', thumb: 'bluefill' });
    expect(c.maxRows).toBe(DROP_DOWN_DEFAULT_ROWS);
  });

  it('gives TSL the rounded green frame, beige on hover', () => {
    const c = resolveDropDownChrome(dropDown(), 'TSL');
    expect(c.border).toMatchObject({ corner: 'uibit_brdr_16wc', edge: 'uibit_brdr_16we', dimension: 16, color: { r: 0.051, g: 0.349, b: 0.271 } });
    expect(c.highlight).toMatchObject({ corner: 'uibit_brdr_16wc', color: { r: 0.8, g: 0.8, b: 0.698 } });
    expect(c.listBorder).toMatchObject({ corner: 'uibit_brdr_16wct', fill: 'uibit_fill_2wt' });
    expect(c.scrollbar).toMatchObject({ arrow: 'uibit_uparrowg', thumb: 'uibit_fill_16g' });
  });

  it('keeps a colour, dimension or inner offset set on an empty nest', () => {
    const struct = dropDown();
    const border = nest(struct, 'BORDER');
    set(border, 'DIMENSION', 4);
    set(border, 'INNEROFFSET', 5);
    border.getFieldByLabel('COLOR').setVector({ x: 0.5, y: 0.25, z: 0 });
    const c = resolveDropDownChrome(struct, 'KOTOR');
    expect(c.border).toMatchObject({ corner: 'boxline1', dimension: 4, innerOffset: 5, color: { r: 0.5, g: 0.25, b: 0 } });
  });

  it('uses an authored border as it is', () => {
    const struct = dropDown();
    set(nest(struct, 'BORDER'), 'CORNER', 'mycorner');
    const c = resolveDropDownChrome(struct, 'KOTOR');
    expect(c.border.corner).toBe('mycorner');
    expect(c.border.edge).toBe('');
    expect(c.border.dimension).toBe(0);
  });

  it('falls SELECTED back to HILIGHT, and LISTBORDER to the game list frame with a solid backing', () => {
    const struct = dropDown();
    set(nest(struct, 'HILIGHT'), 'CORNER', 'hl_corner');
    const c = resolveDropDownChrome(struct, 'KOTOR');
    expect(c.selected.corner).toBe('hl_corner');
    expect(c.listBorder.corner).toBe('boxline1');
    expect(c.listBackground?.opacity).toBeGreaterThan(0.85);
  });

  it('drops the solid backing when LISTBORDER brings its own fill', () => {
    const struct = dropDown();
    set(nest(struct, 'LISTBORDER'), 'FILL', 'myfill');
    expect(resolveDropDownChrome(struct, 'KOTOR').listBackground).toBeNull();
  });

  it('reads CARET and MAXROWS', () => {
    const struct = dropDown();
    const caret = nest(struct, 'CARET');
    set(caret, 'IMAGE', 'downarrow');
    set(caret, 'WIDTH', 12);
    set(caret, 'ROTATE', 180);
    set(struct, 'MAXROWS', 5);
    const c = resolveDropDownChrome(struct, 'KOTOR');
    expect(c.caret).toMatchObject({ image: 'downarrow', width: 12, height: 0, rotate: 180, color: null });
    expect(c.maxRows).toBe(5);
  });

  it('works for a bare struct with none of the nests', () => {
    const struct = new GFFStruct();
    struct.addField(new GFFField(GFFDataType.INT, 'CONTROLTYPE', GUIControlType.DropDown));
    const c = resolveDropDownChrome(struct, 'KOTOR');
    expect(c.border.corner).toBe('boxline1');
    expect(c.caret.image).toBe('');
    expect(c.maxRows).toBe(DROP_DOWN_DEFAULT_ROWS);
  });

  it('writes nothing back into the struct', () => {
    const struct = dropDown();
    resolveDropDownChrome(struct, 'TSL');
    expect(isEmptyBorderNest(nest(struct, 'BORDER'))).toBe(true);
    expect(nest(struct, 'BORDER').getFieldByLabel('DIMENSION').getValue()).toBe(0);
  });
});
