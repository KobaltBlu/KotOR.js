/**
 * Layers as things to put in, take out, swap and put in another order, with the rest of the effect as it was.
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@apps/forge/KotOR', () => jest.requireActual('./modelsOnly'));
jest.mock('@apps/forge/ProjectFileSystem', () => ({
  ProjectFileSystem: { mkdir: async () => true, locate: async (): Promise<undefined> => undefined, writeFile: async () => true, hasRoot: () => true },
}));

import * as KotOR from '@apps/forge/KotOR';
import { copyLayer } from '@apps/forge/spell-designer/copyLayer';
import { cloneModel, deleteLayer, duplicateLayer, findLayer, moveLayer, placeLayer, placeOf, renameLayer, swapLayer } from '@apps/forge/spell-designer/editLayers';
import { beginLayers, findLayers, partsIn, pointOf, type LayeredEffect } from '@apps/forge/spell-designer/layers';
import { changeLength, changeSettings, timesOf } from '@apps/forge/spell-designer/layerSettings';
import { emptyEffect } from '@apps/forge/spell-designer/parts';
import { valuesOf } from '@apps/forge/spell-designer/partValues';
import { ECLIPSE } from '@apps/forge/spell-designer/startEffect';

type Model = KotOR.OdysseyModel;
const eclipse = (): Model => KotOR.parseOdysseyModelAscii(ECLIPSE.model);
const layered = (model: Model): LayeredEffect => ({ layers: beginLayers(model) });
const names = ({ layers }: LayeredEffect): string[] => layers.map(({ name }) => name);
const own = (model: Model, effect: LayeredEffect, name: string) => {
  const layer = findLayer(effect, name);
  const point = pointOf(model, layer);
  return partsIn(model, layer).filter((node) => node !== point).map((node) => valuesOf(model, node));
};
const rootOrder = (model: Model): string[] => model.rootNode.children.map(({ name }) => name);

describe('the layers of an effect, edited', () => {
  it('go elsewhere in the order, in the list and in the model', () => {
    const model = eclipse();
    const effect = layered(model);
    const [first, second, ...rest] = names(effect);
    moveLayer(model, effect, first, 1);
    expect(names(effect)).toEqual([second, first, ...rest]);
    expect(rootOrder(model)).toEqual(effect.layers.map((layer) => pointOf(model, layer)!.name));
    moveLayer(model, effect, second, rest.length + 1);
    expect(names(effect)).toEqual([first, ...rest, second]);
    expect(rootOrder(model)).toEqual(effect.layers.map((layer) => pointOf(model, layer)!.name));
  });

  it('are duplicated with their settings, which go back to how the first one came', () => {
    const model = eclipse();
    const effect = layered(model);
    const name = effect.layers.find(({ type }) => type === 'spark')!.name;
    const came = own(model, effect, name);
    changeSettings(model, effect, findLayer(effect, name), { size: 0.5, starts: 1 });
    const changed = own(model, effect, name);
    const copy = duplicateLayer(model, effect, name);
    expect(names(effect).indexOf(copy.name)).toBe(names(effect).indexOf(name) + 1);
    expect(own(model, effect, copy.name)).toEqual(changed);
    changeSettings(model, effect, copy, { size: undefined, starts: undefined });
    expect(own(model, effect, copy.name)).toEqual(came);
    expect(own(model, effect, name)).toEqual(changed);
  });

  it('leave the others as they are when one is deleted', () => {
    const model = eclipse();
    const effect = layered(model);
    const [gone, ...rest] = names(effect);
    const before = rest.map((name) => own(model, effect, name));
    deleteLayer(model, effect, gone);
    expect(names(effect)).toEqual(rest);
    expect(rest.map((name) => own(model, effect, name))).toEqual(before);
  });

  it('have names of their own', () => {
    const effect = layered(eclipse());
    const [first, second] = names(effect);
    renameLayer(effect, first, ' Comets ');
    expect(names(effect)[0]).toBe('Comets');
    expect(() => renameLayer(effect, second, 'comets')).toThrow('already');
    expect(() => renameLayer(effect, second, '  ')).toThrow('needs a name');
  });

  it('keep where they are when they are copied out of a saved effect', () => {
    const from = eclipse();
    const source = layered(from);
    const [{ name }] = source.layers;
    placeLayer(from, source, name, [1, 2, 3]);
    const saved = cloneModel(from);
    const [found] = findLayers(saved);
    const model = emptyEffect('v_new', from.engine);
    const effect: LayeredEffect = { layers: [] };
    const copy = copyLayer(saved, found, model, effect);
    placeOf(model, copy).forEach((each, i) => expect(each).toBeCloseTo(i + 1));
    expect(partsIn(model, copy)).toHaveLength(partsIn(saved, found).length);
  });

  it('take the place, time and settings of the one they are swapped for', () => {
    const model = eclipse();
    const effect = layered(model);
    const name = effect.layers.find(({ type }) => type === 'spark')!.name;
    const at = names(effect).indexOf(name);
    changeSettings(model, effect, findLayer(effect, name), { size: 0.5, starts: 1 });
    placeLayer(model, effect, name, [0, 0, 2]);
    renameLayer(effect, name, 'My sparks');
    const from = eclipse();
    const piece = findLayers(from).find(({ type }) => type === 'orbit')!;
    const next = swapLayer(model, effect, 'My sparks', from, piece);
    expect(names(effect)[at]).toBe('My sparks');
    expect(next.type).toBe('orbit');
    expect(next.settings.size).toBe(0.5);
    expect(timesOf(model, next)!.starts).toBeCloseTo(1);
    expect(placeOf(model, next)[2]).toBeCloseTo(2);
    expect(effect.layers).toHaveLength(names(layered(eclipse())).length);
  });

  it('keep their settings when the effect is made longer, and it is never too short for them', () => {
    const model = eclipse();
    const effect = layered(model);
    const [layer] = effect.layers;
    const { length } = model.animations[0];
    changeSettings(model, effect, layer, { size: 0.5 });
    const before = timesOf(model, layer)!;
    changeLength(model, effect, length + 2);
    expect(model.animations[0].length).toBeCloseTo(length + 2);
    expect(layer.settings).toEqual({ size: 0.5 });
    expect(timesOf(model, layer)!.starts).toBeCloseTo(before.starts);
    changeLength(model, effect, length);
    expect(model.animations[0].length).toBeCloseTo(length);
    changeLength(model, effect, 0.1);
    for (const each of effect.layers) {
      const { starts, lasts } = timesOf(model, each)!;
      expect(starts + lasts).toBeLessThanOrEqual(model.animations[0].length + 1e-3);
    }
  });
});
