/**
 * When the parts of an effect show, and what their values do over time: read back from the file it is saved as.
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@apps/forge/KotOR', () => jest.requireActual('./modelsOnly'));
jest.mock('@apps/forge/ProjectFileSystem', () => ({ ProjectFileSystem: {} }));
jest.mock('@apps/forge/combat-sim/ProjectTables', () => ({ ProjectTables: class {} }));

import { OdysseyModelEngine as Engines } from '@core/enums/odyssey/OdysseyModelEngine';
import * as KotOR from '@apps/forge/KotOR';
import { copyKeys, momentOf, moveSpan, secondsAt, setKeys, spanOf, startChanging, stopChanging, topOf, valueAt } from '@apps/forge/spell-designer/curves';
import { addPart, burstsOf, emptyEffect, keysIn, partsOf, readValue, setBurst, setKeyValues, type NewPartKind } from '@apps/forge/spell-designer/parts';
import { ECLIPSE } from '@apps/forge/spell-designer/startEffect';

const { OdysseyModelControllerType: Values } = KotOR;
const written = (model: KotOR.OdysseyModel) => {
  const { mdl, mdx } = KotOR.OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false, game: model.engine });
  return KotOR.OdysseyModel.FromBuffers(mdl, mdx, { preserveSourceBinary: false });
};
const eclipse = () => KotOR.parseOdysseyModelAscii(ECLIPSE.model);
/** An effect of 2 seconds with one part. */
function withPart(kind: NewPartKind, engine = Engines.K1) {
  const model = emptyEffect('v_new', engine);
  const node = addPart(model, model.rootNode, kind);
  return { model, node, animation: model.animations[0] };
}
const saved = (model: KotOR.OdysseyModel, name: string, type: number) => {
  const copy = written(model);
  return keysIn(copy.animations[0], copy.nodes.get(name)!, type).map(({ time, values }) => [time, ...values].map((each) => Number(each.toFixed(3))));
};

describe('when a part shows', () => {
  it('is all the time for a new stream, until its bar is stretched', () => {
    const { model, node, animation } = withPart('stream');
    expect(spanOf(model, animation, node)).toMatchObject({ from: 0, to: 2 });
    moveSpan(model, animation, node, 0, 2);
    expect(saved(model, node.name, Values.BirthRate)).toEqual([]);
    moveSpan(model, animation, node, 0.5, 1);
    expect(saved(model, node.name, Values.BirthRate)).toEqual([[0.5, 0], [0.51, 40], [0.99, 40], [1, 0]]);
    const copy = written(model);
    expect(spanOf(copy, copy.animations[0], copy.nodes.get(node.name)!)).toMatchObject({ from: 0.5, to: 1 });
  });

  it.each(['stream', 'light'] as const)('goes where the bar of a %s is put, there and back again', (kind) => {
    const { model, node, animation } = withPart(kind);
    for (const [from, to] of [[0.5, 1], [1.5, 2], [0, 0.5], [0, 2], [0.25, 0.3], [1, 1.75]]) {
      moveSpan(model, animation, node, from, to);
      const span = spanOf(model, animation, node)!;
      expect([span.from, span.to]).toEqual([expect.closeTo(from, 5), expect.closeTo(to, 5)]);
    }
  });

  it('takes all that changes about it along, in proportion', () => {
    const { model, node, animation } = withPart('stream');
    moveSpan(model, animation, node, 0, 1);
    setKeys(model, animation, node, Values.Velocity, [{ time: 0, values: [1] }, { time: 0.5, values: [3] }, { time: 1, values: [2] }]);
    moveSpan(model, animation, node, 1, 1.5);
    expect(saved(model, node.name, Values.Velocity)).toEqual([[1, 1], [1.25, 3], [1.5, 2]]);
  });

  it('is when it moves for a point', () => {
    const { model, node, animation } = withPart('point');
    expect(spanOf(model, animation, node)).toBeUndefined();
    setKeys(model, animation, node, Values.Position, [{ time: 0.5, values: [0, 0, 0] }, { time: 1, values: [0, 0, 2] }]);
    expect(spanOf(model, animation, node)).toMatchObject({ from: 0.5, to: 1 });
    moveSpan(model, animation, node, 1, 2);
    expect(saved(model, node.name, Values.Position)).toEqual([[1, 0, 0, 0], [2, 0, 0, 2]]);
  });

  it('is never for a part that is off', () => {
    const { model, node, animation } = withPart('stream');
    setKeys(model, animation, node, Values.BirthRate, [{ time: 0, values: [0] }]);
    expect(spanOf(model, animation, node)).toBeUndefined();
    expect(() => moveSpan(model, animation, node, 0, 1)).toThrow('shows nothing');
  });

  it('changes nothing of Eclipse when a bar is put back where it was', () => {
    const model = eclipse();
    const [animation] = model.animations;
    const all = (timeOf: (time: number) => unknown) => animation.nodes.map(({ controllers }) => [...controllers].map(([type, { data }]) => [type, data.map((key) => ({ ...key, time: timeOf(key.time) }))]));
    const before = all((time) => expect.closeTo(time, 5));
    let moved = 0;
    for (const { node } of partsOf(model)) {
      const span = spanOf(model, animation, node);
      if (!span) continue;
      moveSpan(model, animation, node, span.from, span.to);
      moved++;
    }
    expect(moved).toBeGreaterThan(20);
    expect(all((time) => time)).toEqual(before);
  });
});

describe('a value over time', () => {
  it('begins as it is at rest, and stays at the most it was', () => {
    const { model, node, animation } = withPart('stream');
    startChanging(model, animation, node, Values.Velocity, [0]);
    expect(saved(model, node.name, Values.Velocity)).toEqual([[0, 1.2], [2, 1.2]]);
    setKeys(model, animation, node, Values.Velocity, [...keysIn(animation, node, Values.Velocity), { time: 1, values: [-5] }]);
    expect(saved(model, node.name, Values.Velocity)).toEqual([[0, 1.2], [1, -5], [2, 1.2]]);
    stopChanging(model, node, Values.Velocity);
    expect(readValue(written(model), written(model).nodes.get(node.name)!, Values.Velocity)).toEqual({ rest: [-5], changes: [] });
  });

  it('goes straight from key to key, and holds before and after them', () => {
    const keys = [{ time: 1, values: [0, 10] }, { time: 3, values: [4, 20] }];
    expect([0, 1, 2, 3, 9].map((time) => valueAt(keys, time))).toEqual([[0, 10], [0, 10], [2, 15], [4, 20], [4, 20]]);
  });

  it('goes along with a copy of the part and of those under it, each with keys of its own', () => {
    const model = eclipse();
    const [animation] = model.animations;
    const path = model.nodes.get('ecl_path0')!;
    const copy = KotOR.duplicateNode(model, path);
    copyKeys(model, path, copy);
    const doneBy = (of: KotOR.OdysseyModel, name: string) => [...of.animations[0].nodes.find((each) => each.name === name)!.controllers].map(([type, { data }]) => [type, data.map(({ time, x, y, z, w, value }) => ({ time, x, y, z, w, value }))]);
    expect(copy.children).toHaveLength(2);
    const read = written(model);
    [path, ...path.children].forEach((node, i) => expect(doneBy(read, [copy, ...copy.children][i].name)).toEqual(doneBy(read, node.name)));
    moveSpan(model, animation, copy, 1, 2);
    expect(spanOf(model, animation, path)!.from).not.toBe(1);
  });

  it('keeps the bends of a curved key that is moved, and saves its new value', () => {
    const { model, node, animation } = withPart('point');
    setKeys(model, animation, node, Values.Position, [{ time: 0, values: [0, 0, 0] }, { time: 1, values: [1, 1, 1] }]);
    const controller = animation.nodes.find(({ name }) => name === node.name)!.controllers.get(Values.Position)!;
    for (const key of controller.data) Object.assign(key, { isBezier: true, a: { x: key.x, y: key.y, z: key.z }, b: { x: -1, y: 0, z: 0 }, c: { x: 2, y: 0, z: 0 } });
    const keys = keysIn(animation, node, Values.Position);
    setKeyValues(node, Values.Position, keys[1].frame, [5, 6, 7]);
    setKeys(model, animation, node, Values.Position, [...keysIn(animation, node, Values.Position), { time: 0.5, values: [2, 2, 2] }]);
    const copy = written(model);
    const read = keysIn(copy.animations[0], copy.nodes.get(node.name)!, Values.Position);
    expect(read.map(({ time, values }) => [time, ...values])).toEqual([[0, 0, 0, 0], [0.5, 2, 2, 2], [1, 5, 6, 7]]);
    expect(read[2].frame).toMatchObject({ isBezier: true, b: { x: -1 }, c: { x: 2 } });
    expect(read[1].frame).toMatchObject({ isBezier: true, b: { x: 0 }, c: { x: 0 } });
  });

  it('has a round number at the top of its graph, with room above', () => {
    expect([0, 0.2, 1, 40, 60, 350].map(topOf)).toEqual([1, expect.closeTo(0.3, 6), 2, 50, 100, 500]);
  });
});

it('finds the moment an effect that lasts is in, and back', () => {
  const model = emptyEffect('v_new', Engines.K1);
  const [begins] = model.animations;
  expect(momentOf(model, 1.5, 4)).toEqual({ animation: begins, time: 1.5 });
  expect(momentOf(model, 3, 4)).toEqual({ animation: begins, time: 2 });
  const loops = KotOR.newAnimation(model, 'duration', 1, 0);
  const ends = KotOR.newAnimation(model, 'cessation', 0.5, 0);
  expect(momentOf(model, 1.5, 4)).toEqual({ animation: begins, time: 1.5 });
  expect(momentOf(model, 3.25, 4)).toEqual({ animation: loops, time: 0.25 });
  expect(momentOf(model, 4.25, 4)).toEqual({ animation: ends, time: 0.25 });
  for (const [animation, time] of [[begins, 1], [loops, 0.75], [ends, 0.3]] as const) {
    expect(momentOf(model, secondsAt(model, animation, time, 4), 4)).toEqual({ animation, time: expect.closeTo(time, 6) });
  }
});

it.each([['K1', Engines.K1], ['TSL', Engines.K2]])('makes a gather and then a burst with nothing but bars, for %s', (_name, engine) => {
  const { model, node: gather, animation } = withPart('stream', engine);
  const burst = addPart(model, model.rootNode, 'burst');
  moveSpan(model, animation, gather, 0, 1);
  setBurst(burstsOf(model)[0], 1.2);
  const copy = written(model);
  expect(spanOf(copy, copy.animations[0], copy.nodes.get(gather.name)!)).toMatchObject({ from: 0, to: 1 });
  expect(burstsOf(copy)).toMatchObject([{ time: expect.closeTo(1.2, 5) }]);
  expect(copy.nodes.has(burst.name)).toBe(true);
});
