/**
 * An area file may leave fields out: each has the game's own default.
 * @jest-environment node
 */
import '@engine/module';
import { describe, expect, it, jest } from '@jest/globals';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { Area } from '@engine/module/area/Area';
import { AreaAreBootstrap } from '@engine/module/area/AreaAreBootstrap';

const hydrate = (fields: [GFFDataType, string, any][]) => {
  const area = new Area('test', new GFFObject(), new GFFObject());
  for(const [type, label, value] of fields) area.are.RootNode.addField(new GFFField(type, label)).setValue(value);
  AreaAreBootstrap.hydrate(area, { applyAreaRenderSettings: jest.fn() } as any);
  return area;
};

describe('area files with fields left out', () => {
  it('an empty one still loads', () => {
    const area = hydrate([]);
    expect(area.alphaTest).toBeCloseTo(0.2);
    expect([area.sun.fogNear, area.sun.fogFar, area.moon.fogNear, area.moon.fogFar]).toEqual([10000, 10000, 10000, 10000]);
    expect(area.rooms).toEqual([]);
    expect(area.unescapable).toBe(false);
  });

  it('gets a map that is never shown, but can be used', () => {
    const map = hydrate([]).areaMap;
    expect(map.available).toBe(false);
    expect(() => { map.revealEntireMap(); map.exportData(); map.updateParty([{ position: { x: 0, y: 0 } }]); }).not.toThrow();
  });

  it('keeps fog distances from going below zero and lower-cases the tag', () => {
    const area = hydrate([[GFFDataType.FLOAT, 'SunFogNear', -5], [GFFDataType.CEXOSTRING, 'Tag', 'EndarSpire'], [GFFDataType.BYTE, 'DisableTransit', 1]]);
    expect(area.sun.fogNear).toBe(0);
    expect(area.tag).toBe('endarspire');
    expect(area.disableTransit).toBe(true);
  });
});
