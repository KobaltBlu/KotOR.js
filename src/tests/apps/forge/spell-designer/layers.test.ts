/**
 * An effect as layers: taken apart and put back it is as it came, and a layer's settings change only that layer.
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@apps/forge/KotOR', () => jest.requireActual('./modelsOnly'));
jest.mock('@apps/forge/ProjectFileSystem', () => ({
  ProjectFileSystem: { mkdir: async () => true, locate: async (): Promise<undefined> => undefined, writeFile: async () => true, hasRoot: () => true },
}));
jest.mock('@apps/forge/combat-sim/ProjectTables', () => ({
  write: async (path: string, bytes: Uint8Array) => jest.requireMock<typeof import('@apps/forge/ProjectFileSystem')>('@apps/forge/ProjectFileSystem').ProjectFileSystem.writeFile(path, bytes),
  ProjectTables: class {},
}));

import * as KotOR from '@apps/forge/KotOR';
import { copyLayer } from '@apps/forge/spell-designer/copyLayer';
import { readEffect, writeEffect } from '@apps/forge/spell-designer/effectFile';
import { beginLayers, findLayers, matchLayers, partsIn, pointOf, separateNames, type Layer, type LayeredEffect, type LayerSettings } from '@apps/forge/spell-designer/layers';
import { applySettings, changeSettings, goneAt, settingsFor, takeUpChanges, timesOf, tintsOf } from '@apps/forge/spell-designer/layerSettings';
import { addPart, burstsOf, emptyEffect, setBurst, setRestValue } from '@apps/forge/spell-designer/parts';
import { sameValues, valuesOf, type PartValues } from '@apps/forge/spell-designer/partValues';
import { ECLIPSE } from '@apps/forge/spell-designer/startEffect';
import { isColored, tint, tintedName } from '@apps/forge/spell-designer/tints';

const { OdysseyModelControllerType: Values } = KotOR;
const eclipse = () => KotOR.parseOdysseyModelAscii(ECLIPSE.model);
const written = (model: KotOR.OdysseyModel) => {
  const { mdl, mdx } = KotOR.OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false, game: model.engine });
  return KotOR.OdysseyModel.FromBuffers(mdl, mdx, { preserveSourceBinary: false });
};
/** Every part's values but those of the points that hold layers. */
const allValues = (model: KotOR.OdysseyModel): Record<string, PartValues> =>
  Object.fromEntries([...model.nodes.values()].filter(({ name }) => !name.startsWith('ly_')).map((node) => [node.name, valuesOf(model, node)]));
const layered = (model: KotOR.OdysseyModel): LayeredEffect => ({ layers: beginLayers(model) });
const ofType = ({ layers }: LayeredEffect, type: Layer['type']): Layer => layers.find((layer) => layer.type === type)!;
const rest = (model: KotOR.OdysseyModel, name: string, type: number) => valuesOf(model, model.nodes.get(name)!).rest[type][0];
const keys = (model: KotOR.OdysseyModel, name: string, type: number) => valuesOf(model, model.nodes.get(name)!).changes.impact[type].map(({ time, value }) => [time, value]);

/** An effect with one burst in it, which goes off at half a second. */
function burstEffect() {
  const model = emptyEffect('v_new', eclipse().engine);
  KotOR.renameNode(model, addPart(model, model.rootNode, 'burst'), 'bang');
  for (const { animation, index } of burstsOf(model)) setBurst({ animation, index }, 0.5);
  return model;
}

describe('the layers of an effect', () => {
  it('hold what looks alike, and finding them changes nothing', () => {
    const model = eclipse();
    const before = allValues(model);
    const layers = findLayers(model);
    expect(layers.find(({ type }) => type === 'orbit')!.parts).toEqual([0, 1, 2, 3, 4, 5].map((i) => `ecl_path${i}`));
    expect(layers.find(({ type }) => type === 'spark')!.parts).toEqual(['ecl_sparks']);
    expect(new Set(layers.map(({ name }) => name)).size).toBe(layers.length);
    expect(allValues(model)).toEqual(before);
    expect(model.nodes.size).toBe(eclipse().nodes.size);
  });

  it('each hang on a point, and every part is as it was', () => {
    const model = eclipse();
    const effect = layered(model);
    for (const layer of effect.layers) expect(pointOf(model, layer)!.parent).toBe(model.rootNode);
    const saved = allValues(written(model));
    for (const [name, values] of Object.entries(allValues(eclipse()))) if (name !== model.rootNode.name) expect([name, sameValues(values, saved[name])]).toEqual([name, true]);
  });

  it('are found again by their points when nothing else tells of them', () => {
    const model = eclipse();
    const { layers } = layered(model);
    expect(findLayers(written(model)).map(({ type, parts }) => [type, parts])).toEqual(layers.map(({ type, parts }) => [type, parts]));
  });

  it('give two parts of one name a name each, and the keys go with the right one', () => {
    const model = eclipse();
    const [sparks, embers] = ['ecl_sparks', 'ecl_embers'].map((name) => model.nodes.get(name)!);
    const clip = model.animations[0];
    const embersKeys = clip.nodes.find(({ name }) => name === 'ecl_embers')!;
    clip.nodes.forEach((node) => { node.nodeNumber = model.nodes.get(node.name.toLowerCase())?.nodeNumber ?? -1; });
    embers.name = embersKeys.name = 'ecl_sparks';
    model.nodes.delete('ecl_embers');
    separateNames(model);
    expect(embers.name).not.toBe(sparks.name);
    expect(embersKeys.name).toBe(embers.name);
    expect(model.nodes.get(embers.name)).toBe(embers);
  });

  it('follow parts that are added and taken away', () => {
    const model = eclipse();
    const effect = layered(model);
    const sparks = ofType(effect, 'spark');
    KotOR.deleteNode(model, pointOf(model, sparks)!);
    addPart(model, model.rootNode, 'light');
    matchLayers(model, effect);
    expect(effect.layers).not.toContain(sparks);
    expect(effect.layers.filter(({ type }) => type === 'light')).toHaveLength(2);
  });
});

describe('the settings of a layer', () => {
  const all: LayerSettings = { size: 2, amount: 3, speed: 1.5, starts: 0.4, lasts: 2.5, turn: 40, tilt: 25, color: [0.1, 1, 0.2], endColor: [0, 0, 1] };

  it('leave the effect exactly as it came once each is back where it was', () => {
    const model = eclipse();
    const effect = layered(model);
    const before = JSON.stringify(allValues(model));
    const { length } = model.animations[0];
    for (const layer of effect.layers) {
      for (const key of settingsFor(model, layer)) {
        changeSettings(model, effect, layer, { [key]: all[key] });
        changeSettings(model, effect, layer, { [key]: undefined });
        expect([layer.name, key, JSON.stringify(allValues(model)) === before]).toEqual([layer.name, key, true]);
      }
    }
    expect(model.animations[0].length).toBe(length);
    expect(effect.came).toBeUndefined();
  });

  it('do not add up: a size asked for twice is that size', () => {
    const model = eclipse();
    const effect = layered(model);
    const sparks = ofType(effect, 'spark');
    const was = rest(model, 'ecl_sparks', Values.SizeStart).value!;
    for (const size of [3, 2, 2]) changeSettings(model, effect, sparks, { size });
    expect(rest(model, 'ecl_sparks', Values.SizeStart).value).toBeCloseTo(was * 2, 6);
    expect(rest(model, 'ecl_sparks', Values.Velocity).value).toBeCloseTo(12, 6);
  });

  it('change only the layer they are of', () => {
    const model = eclipse();
    const effect = layered(model);
    const before = allValues(model);
    const sparks = ofType(effect, 'spark');
    changeSettings(model, effect, sparks, { size: 2, color: [0, 1, 0] });
    const after = allValues(model);
    const own = new Set(partsIn(model, sparks).map(({ name }) => name));
    for (const name of Object.keys(before)) expect([name, sameValues(before[name], after[name])]).toEqual([name, !own.has(name)]);
  });

  it('keep how far particles get when they are faster, in less time', () => {
    const model = eclipse();
    const effect = layered(model);
    const reach = () => rest(model, 'ecl_sparks', Values.Velocity).value! * rest(model, 'ecl_sparks', Values.LifeExp).value!;
    const before = reach();
    changeSettings(model, effect, ofType(effect, 'spark'), { speed: 2 });
    expect(rest(model, 'ecl_sparks', Values.Velocity).value).toBeCloseTo(12, 6);
    expect(reach()).toBeCloseTo(before, 6);
  });

  it('paint particles as bright as they were', () => {
    const model = eclipse();
    const effect = layered(model);
    const before = rest(model, 'ecl_sparks', Values.ColorEnd);
    changeSettings(model, effect, ofType(effect, 'spark'), { color: [0, 1, 0] });
    const { x, y, z } = rest(model, 'ecl_sparks', Values.ColorEnd);
    expect([x, z]).toEqual([0, 0]);
    expect(y).toBeCloseTo(Math.max(before.x!, before.y!, before.z!), 6);
  });

  it('move a layer in time, and make the effect long enough for it', () => {
    const model = eclipse();
    const effect = layered(model);
    const orbit = ofType(effect, 'orbit');
    changeSettings(model, effect, orbit, { starts: 1, lasts: 6 });
    expect(timesOf(model, orbit)).toEqual({ starts: 1, lasts: 6 });
    expect(model.animations[0].length).toBeGreaterThanOrEqual(7);
    for (const { controllers } of model.animations[0].nodes) {
      for (const { data } of controllers.values()) {
        const times = (data as { time: number }[]).map(({ time }) => time);
        expect(times).toEqual([...times].sort((a, b) => a - b));
        expect(times[times.length - 1]).toBeLessThanOrEqual(model.animations[0].length);
      }
    }
  });

  it('have a burst go off at a time of its own, with as many particles', () => {
    const model = burstEffect();
    const effect = layered(model);
    const [layer] = effect.layers;
    expect(timesOf(model, layer)!.starts).toBe(0.5);
    const count = rest(model, 'bang', Values.BirthRate).value!;
    changeSettings(model, effect, layer, { starts: 1 });
    expect(valuesOf(model, model.nodes.get('bang')!).updateMode).toBe('Fountain');
    const sent = keys(model, 'bang', Values.BirthRate).reduce((sum, [time, value], i, all) => (i ? sum + ((value! + all[i - 1][1]!) / 2) * (time! - all[i - 1][0]!) : 0), 0);
    expect(sent).toBeCloseTo(count, 4);
    changeSettings(model, effect, layer, { starts: undefined });
    expect(valuesOf(model, model.nodes.get('bang')!).updateMode).toBe('Explosion');
  });

  it('begin anew for a layer whose parts were changed, and stay for the others', () => {
    const model = eclipse();
    const effect = layered(model);
    const [sparks, orbit] = [ofType(effect, 'spark'), ofType(effect, 'orbit')];
    changeSettings(model, effect, sparks, { size: 2 });
    changeSettings(model, effect, orbit, { size: 2 });
    expect(takeUpChanges(model, effect)).toEqual([]);
    setRestValue(model.nodes.get('ecl_sparks')!, Values.SizeStart, [0.5]);
    expect(takeUpChanges(model, effect)).toEqual([sparks.name]);
    expect([sparks.settings, orbit.settings]).toEqual([{}, { size: 2 }]);
    changeSettings(model, effect, sparks, { size: 2 });
    expect(rest(model, 'ecl_sparks', Values.SizeStart).value).toBeCloseTo(1, 6);
  });
});

describe('the file beside an effect', () => {
  it('brings its settings back after saving, which can still be undone to how it came', () => {
    const model = eclipse();
    const effect = layered(model);
    changeSettings(model, effect, ofType(effect, 'spark'), { size: 2, color: [0, 1, 0] });
    changeSettings(model, effect, ofType(effect, 'orbit'), { starts: 1 });
    const saved = written(model);
    const { tints, ...read } = readEffect(writeEffect({ ...effect, tints: ['a_picture'] }));
    expect(tints).toEqual(['a_picture']);
    expect(read).toEqual(JSON.parse(JSON.stringify(effect)));
    expect(takeUpChanges(saved, read)).toEqual([]);
    for (const layer of read.layers) layer.settings = {};
    applySettings(saved, read);
    expect(read.came).toBeUndefined();
    const [now, before] = [allValues(saved), allValues(eclipse())];
    for (const name of Object.keys(now)) if (name !== saved.rootNode.name) expect([name, sameValues(now[name], before[name])]).toEqual([name, true]);
  });

  it('says what is wrong with one that can not be used', () => {
    expect(() => readEffect('{')).toThrow('not JSON');
    expect(() => readEffect('{}')).toThrow('no layers');
    expect(() => readEffect('{"version":2,"layers":[]}')).toThrow('newer Forge');
    const layer = { name: 'Glow', type: 'glow', parts: ['a'], settings: {} };
    for (const wrong of [{ type: 'nothing' }, { parts: 'a' }, { settings: { size: 99 } }, { settings: { color: [1, 2] } }, { came: {} }]) {
      expect(() => readEffect(JSON.stringify({ version: 1, layers: [{ ...layer, ...wrong }] }))).toThrow('Layer 1');
    }
    expect(readEffect(JSON.stringify({ version: 1, layers: [layer] }))).toEqual({ layers: [layer], tints: [] });
  });
});

describe('a layer of another effect', () => {
  it('comes with all it does, and is there when it was', () => {
    const from = eclipse();
    const model = emptyEffect('v_new', from.engine);
    const effect: LayeredEffect = { layers: [] };
    const orbit = findLayers(from).find(({ type }) => type === 'orbit')!;
    const copy = copyLayer(from, orbit, model, effect);
    const [was, is] = [partsIn(from, orbit), partsIn(model, copy).slice(1)];
    expect(is.map((node, i) => sameValues(valuesOf(from, was[i]), valuesOf(model, node)))).toEqual(was.map(() => true));
    // As long as it needs, and not as what it was taken from needed for the rest.
    expect(model.animations[0].length).toBeGreaterThanOrEqual(goneAt(from, orbit));
    expect(model.animations[0].length).toBeLessThan(from.animations[0].length);
    expect(copyLayer(from, orbit, model, effect).name).not.toBe(copy.name);
  });

  it('bursts when it did, whenever those already there do', () => {
    const from = burstEffect();
    const model = burstEffect();
    const [burst] = burstsOf(model);
    setBurst(burst, 0.2);
    const effect = layered(model);
    const copy = copyLayer(from, findLayers(from)[0], model, effect);
    expect(burstsOf(model).map(({ time }) => time)).toEqual([0.2]);
    expect(timesOf(model, copy)!.starts).toBeCloseTo(0.5, 6);
  });
});

describe('a picture in another color', () => {
  const picture = (...pixels: number[]) => ({ width: pixels.length / 4, height: 1, pixels: new Uint8Array(pixels) });

  it('is as bright and as clear as it was', () => {
    expect([...tint(picture(200, 100, 0, 255, 10, 20, 40, 128), [0, 1, 0.5]).pixels]).toEqual([0, 200, 100, 255, 0, 40, 20, 128]);
  });

  it('is only needed where the picture has a color of its own', () => {
    expect(isColored(picture(200, 200, 200, 255, 50, 50, 50, 255))).toBe(false);
    expect(isColored(picture(200, 60, 20, 255))).toBe(true);
    expect(isColored(picture(200, 200, 200, 255, 255, 0, 0, 0))).toBe(false);
  });

  it('has one name for each color, short enough for the games', () => {
    const name = tintedName('fx_a_long_picture', [1, 0, 0]);
    expect(name).toMatch(/^[a-z0-9_]{1,16}$/);
    expect(tintedName('FX_A_LONG_PICTURE', [1, 0, 0])).toBe(name);
    expect(tintedName('fx_a_long_picture', [0, 1, 0])).not.toBe(name);
  });

  it('is asked for by shapes, which have no other color', () => {
    const model = eclipse();
    const effect = layered(model);
    const shape = ofType(effect, 'shape');
    changeSettings(model, effect, shape, { color: [0, 1, 0] });
    const tints = tintsOf(shape.came!, shape.settings);
    expect(tints).toContainEqual({ picture: 'fx_eclring', color: [0, 1, 0] });
    expect(valuesOf(model, model.nodes.get('ecl_ring')!).picture).toBe(tintedName('fx_eclring', [0, 1, 0]));
  });
});
