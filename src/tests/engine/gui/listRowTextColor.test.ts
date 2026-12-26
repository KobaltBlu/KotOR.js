/**
 * A list can have its own colour for rows that are not selected.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/gui/GUICheckBox', () => ({ GUICheckBox: class {} }));
jest.mock('@engine/gui/list-row/applyProtoTemplateSkin', () => ({ applyProtoTemplateSkin(){} }));

import { Color } from '@math';
import { createDefaultLabelOrProtoItemRow } from '@engine/gui/list-row/defaultListRows';

class Row {
  defaultColor = new Color(0, 0.6588, 0.98);
  drawn: number[] = [];
  createControl(){ return { userData: {} }; }
  setTextColor(...rgb: number[]){ this.drawn = rgb; }
  defaultHighlightColor = new Color(1, 1, 0);
  setList(){} setText(){} buildText(){} addEventListener(){} setHighlightColor(){} setBorderColor(){}
}

function row(rowTextColor?: Color, rowHighlightColor?: Color){
  const list: any = { rowTextColor, rowHighlightColor, bitFlags: {}, itemGroup: { add(){} }, menu: { factory: { GUIProtoItem: Row } } };
  return createDefaultLabelOrProtoItemRow(list, {} as any, 'text', false, {}) as unknown as Row;
}

describe('list row text colour', () => {
  it('uses the list colour when it has one', () => {
    const purple = new Color(0.671, 0.561, 0.871);
    expect(row(purple).drawn).toEqual(purple.toArray());
    expect(row(purple).defaultColor.toArray()).toEqual(purple.toArray());
  });

  it('can have its own colour for the selected row', () => {
    const pale = new Color(0.7, 0.7, 0.6);
    expect(row(undefined, pale).defaultHighlightColor.toArray()).toEqual(pale.toArray());
    expect(row().defaultHighlightColor.toArray()).toEqual([1, 1, 0]);
  });

  it('otherwise keeps the usual colour', () => {
    expect(row().drawn).toEqual([0, 0.6588, 0.98]);
  });
});
