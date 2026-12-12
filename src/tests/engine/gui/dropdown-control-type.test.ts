/**
 * CONTROLTYPE 13 builds a drop-down; every other type builds what it did
 * before, and the schema gives a new drop-down its nests with no art forced.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

const marker = (name: string) => ({ [name]: class { kind = name; } });
jest.mock('@engine/gui/GUIButton', () => marker('GUIButton'));
jest.mock('@engine/gui/GUICheckBox', () => marker('GUICheckBox'));
jest.mock('@engine/gui/GUIControl', () => marker('GUIControl'));
jest.mock('@engine/gui/GUIDropDown', () => marker('GUIDropDown'));
jest.mock('@engine/gui/GUIEditBox', () => marker('GUIEditBox'));
jest.mock('@engine/gui/GUILabel', () => marker('GUILabel'));
jest.mock('@engine/gui/GUIListBox', () => marker('GUIListBox'));
jest.mock('@engine/gui/GUIProgressBar', () => marker('GUIProgressBar'));
jest.mock('@engine/gui/GUIProtoItem', () => marker('GUIProtoItem'));
jest.mock('@engine/gui/GUIScrollBar', () => marker('GUIScrollBar'));
jest.mock('@engine/gui/GUISlider', () => marker('GUISlider'));

import { GUIControlFactory } from '@engine/gui/GUIControlFactory';
import { GUIControlType } from '@core/enums/gui/GUIControlType';
import { GUIControlTypeMask } from '@core/enums/gui/GUIControlTypeMask';
import { createGuiControlStruct } from '@engine/gui/guiControlSchema';

function struct(type: number, tag = 'CTRL'){
  const fields: Record<string, unknown> = { CONTROLTYPE: type, TAG: tag };
  return {
    hasField: (label: string) => label in fields,
    getFieldByLabel: (label: string) => ({ getValue: () => fields[label] }),
  } as any;
}

const build = (type: number, tag?: string) => (GUIControlFactory.FromStruct(struct(type, tag), {} as any, {} as any, false) as any).kind;

describe('drop-down control type', () => {
  it('is 13: above every type the games use, and inside four bits', () => {
    expect(GUIControlType.DropDown).toBe(13);
    expect(GUIControlType.DropDown).toBeGreaterThan(GUIControlType.EditBox);
    expect(GUIControlType.DropDown).toBeLessThan(16);
  });

  it('has its own type bit', () => {
    const others = Object.entries(GUIControlTypeMask)
      .filter(([name, v]) => typeof v === 'number' && name !== 'GUIDropDown')
      .map(([, v]) => v as number);
    for(const bit of others) expect(bit & GUIControlTypeMask.GUIDropDown).toBe(0);
  });

  it('builds a drop-down from 13 and leaves every other type as it was', () => {
    expect(build(13)).toBe('GUIDropDown');
    expect(build(4)).toBe('GUILabel');
    expect(build(6)).toBe('GUIButton');
    expect(build(7)).toBe('GUICheckBox');
    expect(build(8)).toBe('GUISlider');
    expect(build(10)).toBe('GUIProgressBar');
    expect(build(11)).toBe('GUIListBox');
    expect(build(2)).toBe('GUIControl');
    expect(build(14)).toBe('GUIControl');
    expect(build(13, 'EDITBOX')).toBe('GUIEditBox');
  });

  it('gives a new drop-down struct its nests, with no art forced', () => {
    const control = createGuiControlStruct({ type: GUIControlType.DropDown, tag: 'DD' });
    for(const label of ['BORDER', 'HILIGHT', 'SELECTED', 'LISTBORDER', 'CARET', 'TEXT']){
      expect(control.getFieldByLabel(label)?.getChildStructs()[0]).toBeDefined();
    }
    expect(control.getFieldByLabel('MAXROWS').getValue()).toBe(8);
    for(const label of ['BORDER', 'HILIGHT', 'SELECTED', 'LISTBORDER']){
      const nest = control.getFieldByLabel(label).getChildStructs()[0];
      expect(nest.getFieldByLabel('CORNER').getValue()).toBe('');
      expect(nest.getFieldByLabel('EDGE').getValue()).toBe('');
    }
    expect(control.getFieldByLabel('CARET').getChildStructs()[0].getFieldByLabel('IMAGE').getValue()).toBe('');
  });
});
