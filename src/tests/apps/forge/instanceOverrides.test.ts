/**
 * @jest-environment node
 *
 * A placed object overrides its blueprint only in fields both have, and
 * only where the values differ; going back to the blueprint's value gives
 * the object a copy of it.
 */
import { describe, expect, it, jest } from '@jest/globals';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFStruct } from '@core/resource/GFFStruct';
import { CExoLocString } from '@core/resource/CExoLocString';
import { CExoLocSubString } from '@core/resource/CExoLocSubString';

jest.mock('@apps/forge/KotOR', () => ({
  CExoLocString: (jest.requireActual('@core/resource/CExoLocString') as any).CExoLocString,
  CExoLocSubString: (jest.requireActual('@core/resource/CExoLocSubString') as any).CExoLocSubString,
}));

import { instanceOverrides, overridableFields, revertValue, type OverridableField } from '@apps/forge/module-editor/blueprints/instanceOverrides';

const loc = (text: string, ref = -1) => {
  const value = new CExoLocString(ref);
  if (text) value.addSubString(new CExoLocSubString(0, text));
  return value;
};

const blueprint = () => {
  const root = new GFFStruct();
  root.addField(new GFFField(GFFDataType.CEXOSTRING, 'Tag', 'door_bp'));
  root.addField(new GFFField(GFFDataType.CEXOSTRING, 'LinkedTo', ''));
  root.addField(new GFFField(GFFDataType.BYTE, 'LinkedToFlags', 0));
  root.addField(new GFFField(GFFDataType.CEXOLOCSTRING, 'LocalizedName', loc('Blast Door')));
  root.addField(new GFFField(GFFDataType.CEXOSTRING, 'TemplateResRef', 'door_bp'));
  return root;
};

const shown: OverridableField[] = [
  { propertyName: 'templateResRef', label: 'Template ResRef', gffLabel: 'TemplateResRef', type: 'string' },
  { propertyName: 'tag', label: 'Tag', gffLabel: 'Tag', type: 'string' },
  { propertyName: 'localizedName', label: 'Name', gffLabel: 'LocalizedName', type: 'CExoLocString' },
  { propertyName: 'position', label: 'Position', gffLabel: 'Position', type: 'number' },
];

describe('instanceOverrides', () => {
  it('lists the fields a kind can override, never the template or a field twice', () => {
    const fields = overridableFields('ForgeDoor', shown);
    const labels = fields.map((f) => f.gffLabel);
    expect(labels).not.toContain('TemplateResRef');
    expect(labels).toEqual(expect.arrayContaining(['Tag', 'LocalizedName', 'LinkedTo', 'LinkedToModule', 'LinkedToFlags', 'TransitionDestin']));
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('finds only fields both have whose values differ', () => {
    const door = { templateResRef: 'other', tag: 'door_mine', localizedName: loc('Blast Door'), linkedTo: '', linkedToFlags: 2, position: 5 };
    const overrides = instanceOverrides(door, blueprint(), overridableFields('ForgeDoor', shown));
    expect(overrides.map((o) => o.field.gffLabel).sort()).toEqual(['LinkedToFlags', 'Tag']);
    const tag = overrides.find((o) => o.field.gffLabel === 'Tag')!;
    expect([tag.instanceText, tag.blueprintText]).toEqual(['door_mine', 'door_bp']);
  });

  it('counts a tag differing only in case as the same', () => {
    const door = { tag: 'DOOR_BP' };
    expect(instanceOverrides(door, blueprint(), overridableFields('ForgeDoor', shown))).toEqual([]);
  });

  it('compares localized strings by reference and text', () => {
    const named = { localizedName: loc('Cargo Door') };
    const override = instanceOverrides(named, blueprint(), shown)[0];
    expect(override.field.gffLabel).toBe('LocalizedName');
    expect(override.blueprintText).toBe('Blast Door');
    // Going back gives the object its own copy, not the blueprint's.
    const value = revertValue(override) as CExoLocString;
    expect(value.getValue()).toBe('Blast Door');
    expect(value).not.toBe(override.blueprintValue);
  });

  it('has nothing to compare without a blueprint', () => {
    expect(instanceOverrides({ tag: 'x' }, undefined, shown)).toEqual([]);
  });
});
