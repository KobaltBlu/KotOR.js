/**
 * Taking an effect apart and changing it: what is changed is what its written file holds.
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

import { OdysseyModelEngine as Engines } from '@core/enums/odyssey/OdysseyModelEngine';
import * as KotOR from '@apps/forge/KotOR';
import {
  addPart, burstsOf, changingValues, emptyEffect, isLasting, kindOf, missingValues, NEW_PARTS, partsOf, picturesOf, readValue, setBurst, setKeyValues, setRestValue, valueGroups, withSilent,
  type NewPartKind,
} from '@apps/forge/spell-designer/parts';
import { ECLIPSE } from '@apps/forge/spell-designer/startEffect';

const { OdysseyModelControllerType: Values } = KotOR;
const eclipse = () => KotOR.parseOdysseyModelAscii(ECLIPSE.model);
const written = (model: KotOR.OdysseyModel) => {
  const { mdl, mdx } = KotOR.OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false, game: model.engine });
  return KotOR.OdysseyModel.FromBuffers(mdl, mdx, { preserveSourceBinary: false });
};
const named = (model: KotOR.OdysseyModel, name: string) => model.nodes.get(name)!;

describe('the parts of Eclipse', () => {
  it('come each before those under it, and say what they are', () => {
    const parts = partsOf(eclipse());
    expect(parts).toHaveLength(eclipse().nodes.size - 1);
    const at = (name: string) => parts.findIndex(({ node }) => node.name === name);
    expect(parts[at('ecl_path0')]).toMatchObject({ kind: 'point', depth: 0 });
    expect(parts[at('ecl_trail0')]).toMatchObject({ kind: 'stream', depth: 1 });
    expect(parts[at('ecl_head0')]).toMatchObject({ kind: 'single', depth: 1 });
    expect(parts[at('ecl_sigil')]).toMatchObject({ kind: 'shape', depth: 0 });
    expect(at('ecl_trail0')).toBeGreaterThan(at('ecl_path0'));
    expect(at('ecl_trail0')).toBeLessThan(at('ecl_path1'));
    expect(isLasting(eclipse())).toBe(false);
  });

  it('draw with the pictures that come with it', () => {
    expect(picturesOf(eclipse())).toEqual(ECLIPSE.pictures.map(({ name }) => name).sort());
  });

  it('keep a new colour of the sparks when it is saved, and nothing else changes', () => {
    const model = eclipse();
    setRestValue(named(model, 'ecl_sparks'), Values.ColorMid, [0, 0.5, 1]);
    const saved = written(model);
    const before = written(eclipse());
    for (const { node } of partsOf(saved)) {
      for (const { type } of KotOR.trackTypesFor(node.nodeType)) {
        const now = readValue(saved, node, type);
        if (node.name === 'ecl_sparks' && type === Values.ColorMid) expect(now.rest).toEqual([0, 0.5, 1]);
        else expect(JSON.stringify(now)).toBe(JSON.stringify(readValue(before, named(before, node.name), type)));
      }
    }
  });

  it('show how many sparks there are at each time, since that wins over what is set at rest', () => {
    const model = eclipse();
    const sparks = named(model, 'ecl_sparks');
    const { rest, changes } = readValue(model, sparks, Values.BirthRate);
    expect(rest).toEqual([0]);
    expect(changes).toHaveLength(1);
    const most = changes[0].keys.reduce((a, b) => (b.values[0] > a.values[0] ? b : a));
    expect(most.values[0]).toBeGreaterThan(0);
    setKeyValues(sparks, Values.BirthRate, most.frame, [7]);
    const saved = readValue(written(model), sparks, Values.BirthRate).changes[0].keys;
    expect(saved.map(({ time }) => time)).toEqual(changes[0].keys.map(({ time }) => expect.closeTo(time, 5)));
    expect(saved.find(({ time }) => Math.abs(time - most.time) < 1e-4)!.values).toEqual([7]);
  });

  it('give places as they are, not as the file counts them', () => {
    const model = eclipse();
    const path = named(model, 'ecl_path0');
    setRestValue(path, Values.Position, [1, 2, 3]);
    const { keys } = readValue(model, path, Values.Position).changes[0];
    setKeyValues(path, Values.Position, keys[1].frame, [4, 5, 6]);
    expect(readValue(model, path, Values.Position).changes[0].keys[1].values).toEqual([4, 5, 6]);
    expect(keys[1].frame).toMatchObject({ x: 3, y: 3, z: 3 });
  });

  it('are silent only in the copy that is shown', () => {
    const model = eclipse();
    const before = JSON.stringify(partsOf(model).map(({ node }) => KotOR.restKeys(node)));
    const shown = withSilent(model, (name) => name !== 'ecl_sparks');
    expect(JSON.stringify(partsOf(model).map(({ node }) => KotOR.restKeys(node)))).toBe(before);
    expect(partsOf(shown).map(({ node }) => node.name)).toEqual(partsOf(model).map(({ node }) => node.name));
    for (const { node, kind } of partsOf(shown)) {
      if (kind === 'shape') expect((node as KotOR.OdysseyModelNodeMesh).flagRender).toBeFalsy();
      if (kind !== 'stream' && kind !== 'single' && kind !== 'burst') continue;
      const { rest, changes } = readValue(shown, node, Values.BirthRate);
      if (node.name === 'ecl_sparks') expect(changes).toHaveLength(1);
      else expect({ rest, changes }).toEqual({ rest: [0], changes: [] });
    }
    // The comets still move, for whatever is on them.
    expect(changingValues(shown, named(shown, 'ecl_path0')).map(({ type }) => type)).toContain(Values.Position);
    expect(withSilent(model, () => false)).toBe(model);
  });
});

describe.each([['K1', Engines.K1], ['TSL', Engines.K2]])('a new effect for %s', (_name, engine) => {
  it.each(Object.keys(NEW_PARTS) as NewPartKind[])('can have a %s, which its file keeps', (kind) => {
    const model = emptyEffect('v_new', engine);
    const { name } = addPart(model, model.rootNode, kind);
    const saved = written(model);
    expect(kindOf(named(saved, name))).toBe(kind);
    if (kind === 'light') expect(readValue(saved, named(saved, name), Values.Radius).rest![0]).toBeGreaterThan(0);
    if (kind !== 'stream' && kind !== 'burst') return;
    for (const type of [Values.BirthRate, Values.LifeExp, Values.SizeStart, Values.AlphaStart]) {
      expect(readValue(saved, named(saved, name), type).rest![0]).toBeGreaterThan(0);
    }
  });

  it('sets its bursts off once for all of them', () => {
    const model = emptyEffect('v_new', engine);
    addPart(model, model.rootNode, 'burst');
    addPart(model, model.rootNode, 'burst');
    expect(burstsOf(model)).toHaveLength(1);
    setBurst(burstsOf(model)[0], 1.25);
    expect(burstsOf(written(model))).toMatchObject([{ time: 1.25 }]);
  });
});

it('has every value of an emitter in one group, and offers those it lacks', () => {
  const model = emptyEffect('v_new', Engines.K1);
  const node = addPart(model, model.rootNode, 'stream');
  const grouped = valueGroups(node).flatMap(({ types }) => [...types]);
  expect(new Set(grouped).size).toBe(grouped.length);
  expect([...grouped].sort()).toEqual([...node.controllers.keys()].sort());
  const [missing] = missingValues(node);
  if (missing) {
    setRestValue(node, missing.type, Array(KotOR.keyValueCount(missing.type, node.nodeType)).fill(0));
    expect(missingValues(node)).not.toContainEqual(missing);
  }
});
