/**
 * How far forward a beam goes, and how full an effect is.
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@apps/forge/KotOR', () => jest.requireActual('./modelsOnly'));
jest.mock('@apps/forge/ProjectFileSystem', () => ({ ProjectFileSystem: {} }));
jest.mock('@apps/forge/combat-sim/ProjectTables', () => ({}));

import * as KotOR from '@apps/forge/KotOR';
import { checkEffect } from '@apps/forge/spell-designer/checkEffect';
import { mostLights, mostParticles } from '@apps/forge/spell-designer/crowd';
import { setKeys } from '@apps/forge/spell-designer/curves';
import { placeLayer } from '@apps/forge/spell-designer/editLayers';
import { beginLayers } from '@apps/forge/spell-designer/layers';
import { changeSettings } from '@apps/forge/spell-designer/layerSettings';
import { addPart, emptyEffect, partsOf, setRestValue } from '@apps/forge/spell-designer/parts';
import { goesToSomeone, lengthFor, reachOf } from '@apps/forge/spell-designer/reach';
import { READY_MADE } from '@apps/forge/spell-designer/readyMade';

const { OdysseyModelControllerType: Values, OdysseyModelEngine } = KotOR;
const all = READY_MADE.flatMap(({ layers }) => layers);
const made = (name: string) => {
  const model = emptyEffect('v_mine', OdysseyModelEngine.K1);
  all.find((each) => each.name === name)!.add(model, model.rootNode);
  return { model, effect: { layers: beginLayers(model) } };
};

describe('a beam for a second person', () => {
  it('knows which of the ready-made layers go to someone', () => {
    expect(all.map(({ name }) => name).filter((name) => goesToSomeone(made(name).model)).sort()).toEqual(['Arc', 'Ray', 'Spray']);
  });

  it('gives a straight beam no branches, as the games do', () => {
    const bolts = (name: string) => partsOf(made(name).model).filter(({ kind }) => kind === 'lightning').map(({ node }) => (node as KotOR.OdysseyModelNodeEmitter).branchCount);
    expect([bolts('Ray'), bolts('Arc')]).toEqual([[0, 0], [1]]);
  });

  it.each([['Arc', 5], ['Ray', 6]])('makes %s just long enough, wherever it begins', (name, far) => {
    const { model, effect } = made(name);
    const [layer] = effect.layers;
    expect(reachOf(model, layer)).toEqual({ from: 0, to: expect.closeTo(far, 3) });
    placeLayer(model, effect, layer.name, [0, 0.5, 0]);
    changeSettings(model, effect, layer, { length: 1.5 });
    const reach = reachOf(model, layer)!;
    expect(reach.to).toBeCloseTo(0.5 + far * 1.5, 3);
    changeSettings(model, effect, layer, { length: lengthFor(reach, 1.5, 4) });
    expect(reachOf(model, layer)!.to).toBeCloseTo(4, 3);
  });
});

describe('how full an effect is', () => {
  it('counts what a stream has in the air at once', () => {
    const model = emptyEffect('v_mine', OdysseyModelEngine.K1);
    const node = addPart(model, model.rootNode, 'stream');
    setRestValue(node, Values.BirthRate, [100]);
    setRestValue(node, Values.LifeExp, [0.5]);
    const [animation] = model.animations;
    expect(mostParticles(model)).toEqual({ count: 50, parts: [[node.name, 50]] });
    // On for only a fifth of a second.
    setKeys(model, animation, node, Values.BirthRate, [{ time: 0, values: [100] }, { time: 0.2, values: [100] }, { time: 0.21, values: [0] }]);
    const { count } = mostParticles(model);
    expect(count).toBeGreaterThanOrEqual(15);
    expect(count).toBeLessThanOrEqual(25);
  });

  it('says which part to lower when there are too many', () => {
    const model = emptyEffect('v_mine', OdysseyModelEngine.K1);
    const [few, many] = [addPart(model, model.rootNode, 'stream'), addPart(model, model.rootNode, 'stream')];
    setRestValue(few, Values.BirthRate, [10]);
    setRestValue(many, Values.BirthRate, [4000]);
    setRestValue(many, Values.LifeExp, [1]);
    expect(checkEffect(model, 'v_mine', () => ({}))).toEqual([{ part: many.name, says: expect.stringContaining('particles at once') }]);
  });

  it('counts the lights that are on together', () => {
    const model = emptyEffect('v_mine', OdysseyModelEngine.K1);
    const lights = [0, 1, 2, 3].map(() => addPart(model, model.rootNode, 'light'));
    const [animation] = model.animations;
    for (const light of lights) setKeys(model, animation, light, Values.Multiplier, [{ time: 0, values: [1] }, { time: animation.length, values: [1] }]);
    expect(mostLights(model).count).toBe(4);
    expect(checkEffect(model, 'v_mine', () => ({}))).toEqual([{ part: expect.any(String), says: expect.stringContaining('4 lights') }]);
    setKeys(model, animation, lights[0], Values.Multiplier, [{ time: 0, values: [0] }, { time: animation.length, values: [0] }]);
    expect(mostLights(model).count).toBe(3);
  });

  it('finds a model it throws that nobody has', () => {
    const model = emptyEffect('v_mine', OdysseyModelEngine.K1);
    const node = addPart(model, model.rootNode, 'stream') as KotOR.OdysseyModelNodeEmitter;
    node.chunkResRef = 'My_Rock';
    const say = (facts: object) => checkEffect(model, 'v_mine', () => ({}), (name) => (name === 'my_rock' ? facts : {}));
    expect(say({})).toEqual([]);
    expect(say({ isMissing: true })).toEqual([{ part: node.name, says: expect.stringContaining('neither the project nor the game') }]);
    expect(say({ isLoose: true })).toEqual([{ part: node.name, says: expect.stringContaining('Override') }]);
  });
});
