/**
 * What can be added ready-made: each shows something, is saved whole, and can be timed on the timeline.
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@apps/forge/KotOR', () => jest.requireActual('./modelsOnly'));
jest.mock('@apps/forge/ProjectFileSystem', () => ({ ProjectFileSystem: {} }));
jest.mock('@apps/forge/combat-sim/ProjectTables', () => ({ ProjectTables: class {} }));

import { OdysseyModelEngine as Engines } from '@core/enums/odyssey/OdysseyModelEngine';
import * as KotOR from '@apps/forge/KotOR';
import { moveSpan, spanOf } from '@apps/forge/spell-designer/curves';
import { burstsOf, emptyEffect, keysIn, partsOf, picturesOf, readValue, setBurst } from '@apps/forge/spell-designer/parts';
import { spinOf } from '@apps/forge/spell-designer/paths';
import { PRESETS } from '@apps/forge/spell-designer/presets';
import { ECLIPSE } from '@apps/forge/spell-designer/startEffect';

const { OdysseyModelControllerType: Values } = KotOR;
const ALL = PRESETS.flatMap(({ presets }) => presets);
const preset = (name: string) => ALL.find((each) => each.name === name)!;
const written = (model: KotOR.OdysseyModel) => {
  const { mdl, mdx } = KotOR.OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false, game: model.engine });
  return KotOR.OdysseyModel.FromBuffers(mdl, mdx, { preserveSourceBinary: false });
};
const with_ = (name: string, engine = Engines.K1) => {
  const model = emptyEffect('v_new', engine);
  return { model, node: preset(name).add(model, model.rootNode), animation: model.animations[0] };
};

describe.each([['K1', Engines.K1], ['TSL', Engines.K2]])('for %s', (_game, engine) => {
  it.each(ALL.map(({ name }) => name))('%s is saved whole, and shows at some time', (name) => {
    const { model, node } = with_(name, engine);
    const copy = written(model);
    expect(partsOf(copy).map(({ node: { name: each }, kind, depth }) => [each, kind, depth])).toEqual(partsOf(model).map(({ node: { name: each }, kind, depth }) => [each, kind, depth]));
    expect(copy.nodes.has(node.name)).toBe(true);
    for (const { node: each, kind } of partsOf(copy)) {
      const span = spanOf(copy, copy.animations[0], each);
      if (kind === 'point' && name === 'Point') continue;
      if (kind === 'end') continue;
      expect(span!.to).toBeLessThanOrEqual(copy.animations[0].length);
      expect(span!.to - span!.from).toBeGreaterThan(0.1);
      const flags = (each as KotOR.OdysseyModelNodeEmitter).nFlags;
      expect(flags).toBe((model.nodes.get(each.name) as KotOR.OdysseyModelNodeEmitter).nFlags);
    }
  });
});

it('draws only with pictures of both games, or ones it says it brings', () => {
  const both = ['fx_flare01', 'fx_flare02', 'fx_smoke', 'fx_lightning'];
  for (const { name, pictures = [] } of ALL) {
    const { model } = with_(name);
    for (const picture of picturesOf(model)) expect([...both, ...pictures]).toContain(picture);
    for (const picture of pictures) expect(ECLIPSE.pictures.map((each) => each.name)).toContain(picture);
  }
});

it('sets off with the burst there is, and fits in what is left of the effect', () => {
  const model = emptyEffect('v_new', Engines.K1);
  const [animation] = model.animations;
  setBurst({ animation }, 1.7);
  for (const name of ['Flash', 'Ground Ring', 'Pillar', 'Light Flare']) {
    const node = preset(name).add(model, model.rootNode);
    const span = spanOf(model, animation, node)!;
    expect(span.from).toBeGreaterThan(1.65);
    expect(span.from).toBeLessThan(1.75);
    expect(span.to).toBeLessThanOrEqual(2);
  }
  preset('Sparks').add(model, model.rootNode);
  expect(burstsOf(model)).toHaveLength(1);
});

it('hangs a comet on a path, and lightning on two ends', () => {
  const comet = with_('Comet');
  expect(comet.node.children.map(({ name }) => name)).toEqual(['head', 'trail']);
  // The glow goes along, and the trail stays where it was left.
  expect(comet.node.children.map((each) => ((each as KotOR.OdysseyModelNodeEmitter).nFlags & KotOR.OdysseyModelEmitterFlag.INHERIT) !== 0)).toEqual([true, false]);
  const keys = keysIn(comet.animation, comet.node, Values.Position);
  expect(Math.hypot(...keys[keys.length - 1].values.slice(0, 2))).toBeCloseTo(0, 5);
  const bolt = with_('Lightning');
  expect(partsOf(written(bolt.model)).map(({ kind }) => kind)).toEqual(['lightning', 'end']);
  expect((written(bolt.model).nodes.get('far_end') as KotOR.OdysseyModelNodeReference).modelName.toLowerCase()).toBe('fx_ref');
});

it('turns lightning on and off by its width, since the games work out how many points it has', () => {
  const { model, node, animation } = with_('Lightning');
  expect(spanOf(model, animation, node)).toMatchObject({ from: 0, to: 2 });
  moveSpan(model, animation, node, 0.5, 1);
  const copy = written(model);
  const [read, bolt] = [copy.animations[0], copy.nodes.get(node.name)!];
  expect(spanOf(copy, read, bolt)).toMatchObject({ from: 0.5, to: 1 });
  for (const type of [Values.SizeStart, Values.SizeMid, Values.SizeEnd]) expect(keysIn(read, bolt, type).map(({ values }) => values[0] > 0)).toEqual([false, true, true, false]);
  expect(readValue(copy, bolt, Values.BirthRate).changes).toEqual([]);
});

it('turns a disc on the floor', () => {
  const { node, animation } = with_('Ground Disc');
  expect(spinOf(animation, node)).toBeCloseTo(30, 3);
});
