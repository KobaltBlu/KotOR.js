/**
 * @jest-environment node
 *
 * The area's own entry beats the template, except where the template is named to win.
 */
import { describe, expect, it, jest } from '@jest/globals';

let blueprint: ArrayBuffer | Uint8Array;
jest.mock('@engine/loaders', () => ({ ResourceLoader: { loadCachedResource: () => blueprint } }));

import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { GameObjectLoadPipeline } from '@engine/module/serialization/GameObjectLoadPipeline';

function gff(fields: Record<string, string>): GFFObject {
  const out = new GFFObject();
  for(const [label, value] of Object.entries(fields)){
    out.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, label)).setValue(value);
  }
  return out;
}
const load = (instance: GFFObject, blueprintWins?: string[]) => {
  GameObjectLoadPipeline.mergeBlueprint(instance, {
    refField: 'TemplateResRef', resourceKey: 'utd', runtimeResRef: 'door', blueprintWins,
  });
  return (label: string) => instance.RootNode.getFieldByLabel(label)?.getValue();
};

describe('merging a template into an area entry', () => {
  it('keeps the entry\'s own fields unless told otherwise', () => {
    blueprint = gff({ Tag: 'template_door', KeyName: 'key' }).getExportBuffer();
    const read = load(gff({ Tag: 'area_door', LinkedTo: 'wp' }));
    expect([read('Tag'), read('KeyName'), read('LinkedTo')]).toEqual(['area_door', 'key', 'wp']);
  });

  it('takes a named field from the template when it has one', () => {
    blueprint = gff({ Tag: 'template_door' }).getExportBuffer();
    expect(load(gff({ Tag: 'area_door' }), ['Tag'])('Tag')).toBe('template_door');
    blueprint = gff({ KeyName: 'key' }).getExportBuffer();
    expect(load(gff({ Tag: 'area_door' }), ['Tag'])('Tag')).toBe('area_door');
  });
});
