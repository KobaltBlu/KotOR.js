/**
 * Parts that go along a path, spin or stand in a ring: read back from the file they are saved in.
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@apps/forge/KotOR', () => jest.requireActual('./modelsOnly'));

import { OdysseyModelEngine as Engines } from '@core/enums/odyssey/OdysseyModelEngine';
import { Quaternion, Vector3 } from '@math';
import * as KotOR from '@apps/forge/KotOR';
import { delay, setKeys, spanOf, valueAt } from '@apps/forge/spell-designer/curves';
import { addPart, emptyEffect, keysIn, partsOf, setRestValue } from '@apps/forge/spell-designer/parts';
import { followPath, pathKeys, repeatAround, setSpin, spinOf, type Path } from '@apps/forge/spell-designer/paths';

const { OdysseyModelControllerType: Values } = KotOR;
const CIRCLE: Path = { kind: 'circle', from: 0.5, to: 1.5, pace: 'even', end: [0, 0, 0], radius: 2, endRadius: 0, turns: 1, rise: 1 };
const written = (model: KotOR.OdysseyModel) => {
  const { mdl, mdx } = KotOR.OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false, game: model.engine });
  return KotOR.OdysseyModel.FromBuffers(mdl, mdx, { preserveSourceBinary: false });
};
const near = (values: readonly number[], wanted: readonly number[], digits = 3) => expect(values).toEqual(wanted.map((each) => expect.closeTo(each, digits)));
function withPoint(engine = Engines.K1) {
  const model = emptyEffect('v_new', engine);
  const point = addPart(model, model.rootNode, 'point');
  KotOR.setNodeRestPosition(point, { x: 0, y: 2, z: 0.5 });
  return { model, point, animation: model.animations[0] };
}

describe('a path', () => {
  it('goes round what the part hangs on, from the side it is on', () => {
    const keys = pathKeys([0, 2, 0.5], CIRCLE);
    near(keys[0].values, [0, 2, 0.5]);
    near(keys[keys.length - 1].values, [0, 2, 1.5]);
    near(valueAt(keys, 0.75), [-2, 0, 0.75], 1);
    expect([keys[0].time, keys[keys.length - 1].time]).toEqual([0.5, 1.5]);
    for (const { values: [x, y] } of keys) expect(Math.hypot(x, y)).toBeCloseTo(2, 6);
    near(valueAt(pathKeys([0, 2, 0.5], { ...CIRCLE, turns: -1 }), 0.75), [2, 0, 0.75], 1);
  });

  it('winds in, gets faster, or goes straight', () => {
    const spiral = pathKeys([2, 0, 0], { ...CIRCLE, kind: 'spiral', turns: 2 });
    near(spiral[spiral.length - 1].values, [0, 0, 1]);
    const line: Path = { ...CIRCLE, kind: 'line', end: [4, 0, 0] };
    expect(pathKeys([0, 0, 0], line)).toHaveLength(2);
    const [faster, slower] = (['faster', 'slower'] as const).map((pace) => valueAt(pathKeys([0, 0, 0], { ...line, pace }), 1)[0]);
    expect(faster).toBeLessThan(1.5);
    expect(slower).toBeGreaterThan(2.5);
  });

  it.each([['K1', Engines.K1], ['TSL', Engines.K2]])('is saved as keys, with the part waiting where it begins, for %s', (_name, engine) => {
    const { model, point, animation } = withPoint(engine);
    followPath(model, animation, point, { ...CIRCLE, radius: 3 });
    // Another in its place begins from where the first did.
    followPath(model, animation, point, { ...CIRCLE, radius: 3 });
    const copy = written(model);
    const node = copy.nodes.get(point.name)!;
    near([node.position.x, node.position.y, node.position.z], [0, 3, 0.5]);
    const keys = keysIn(copy.animations[0], node, Values.Position);
    expect(keys).toHaveLength(19);
    near(keys[18].values, [0, 3, 1.5]);
    expect(() => followPath(model, animation, point, { ...CIRCLE, to: 0.5 })).toThrow('arrive');
  });
});

describe('a spin', () => {
  it.each([90, -200, 720, 25])('of %s degrees a second is that fast when it is read back', (degrees) => {
    const { model, point, animation } = withPoint();
    KotOR.setNodeRestOrientation(point, new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.8));
    setSpin(model, animation, point, degrees);
    const copy = written(model);
    expect(spinOf(copy.animations[0], copy.nodes.get(point.name)!)).toBeCloseTo(degrees, 1);
    // It turns about its own upright, which stays where it was.
    const [, turned] = keysIn(copy.animations[0], copy.nodes.get(point.name)!, Values.Orientation);
    const [x, y, z, w] = turned.values;
    near(new Vector3(0, 0, 1).applyQuaternion(new Quaternion(x, y, z, w)).toArray(), new Vector3(0, 0, 1).applyQuaternion(point.quaternion).toArray());
    setSpin(model, animation, point, 0);
    expect(spinOf(animation, point)).toBe(0);
    expect(keysIn(animation, point, Values.Orientation)).toEqual([]);
  });

  it('makes whole turns in what loops, and is none when it tumbles', () => {
    const { model, point } = withPoint();
    const loops = KotOR.newAnimation(model, 'duration', 1.5, 0);
    setSpin(model, loops, point, 100);
    expect(spinOf(loops, point)).toBeCloseTo(240, 3);
    setKeys(model, loops, point, Values.Orientation, [{ time: 0, values: [0, 0, 0, 1] }, { time: 1, values: [0.7071, 0, 0, 0.7071] }]);
    expect(spinOf(loops, point)).toBeUndefined();
  });
});

describe('a ring', () => {
  it('stands evenly around, with all that is under each and all they do', () => {
    const { model, point, animation } = withPoint();
    addPart(model, point, 'stream');
    followPath(model, animation, point, { ...CIRCLE, kind: 'line', end: [0, 0, 0.5] });
    const last = repeatAround(model, animation, point, { count: 4, later: 0, isTogether: false });
    const copy = written(model);
    const points = partsOf(copy).filter(({ kind }) => kind === 'point').map(({ node }) => node);
    expect(points).toHaveLength(4);
    expect(points[3].name).toBe(last.name);
    points.forEach((node, i) => {
      expect(node.children).toHaveLength(1);
      const [begins, ends] = keysIn(copy.animations[0], node, Values.Position);
      near(begins.values, [-2 * Math.sin(i * Math.PI / 2), 2 * Math.cos(i * Math.PI / 2), 0.5]);
      near(ends.values, [0, 0, 0.5]);
      // Each looks outward from its own side.
      near(new Vector3(0, 1, 0).applyQuaternion(node.quaternion).toArray(), [-Math.sin(i * Math.PI / 2), Math.cos(i * Math.PI / 2), 0]);
    });
  });

  it('can begin one after the other, and still end at once', () => {
    for (const isTogether of [false, true]) {
      const { model, point, animation } = withPoint();
      followPath(model, animation, point, CIRCLE);
      repeatAround(model, animation, point, { count: 3, later: 0.1, isTogether });
      const spans = partsOf(model).map(({ node }) => spanOf(model, animation, node)!);
      expect(spans.map(({ from }) => from)[1]).toBeGreaterThan(0.55);
      near(spans.map(({ to }) => to), isTogether ? [1.5, 1.5, 1.5] : [1.5, 1.6, 1.7]);
    }
  });

  it('cuts off what would come after the end, and brings in late what was always there', () => {
    const { model, point, animation } = withPoint();
    const stream = addPart(model, point, 'stream');
    setKeys(model, animation, point, Values.Position, [{ time: 0, values: [0, 0, 0] }, { time: 2, values: [2, 0, 0] }]);
    delay(model, animation, point, 0.5);
    near(keysIn(animation, point, Values.Position).flatMap(({ time, values }) => [time, values[0]]), [0.5, 0, 2, 1.5]);
    near([spanOf(model, animation, stream)!.from, spanOf(model, animation, stream)!.to], [0.5, 2]);
  });

  it('is not late in what loops', () => {
    const { model, point } = withPoint();
    const loops = KotOR.newAnimation(model, 'duration', 1, 0);
    followPath(model, loops, point, { ...CIRCLE, from: 0, to: 1 });
    const last = repeatAround(model, loops, point, { count: 2, later: 0.3, isTogether: false });
    expect(keysIn(loops, last, Values.Position)[0].time).toBe(0);
    setRestValue(last, Values.Position, [0, 0, 0]);
  });
});
