/**
 * Layers that come ready-made, and the effects to begin with that are made of them.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import fs from 'fs';
import path from 'path';

jest.mock('@apps/forge/KotOR', () => ({ ...jest.requireActual<object>('./modelsOnly'), ResourceLoader: {} }));
jest.mock('@apps/forge/ProjectFileSystem', () => ({
  ProjectFileSystem: { mkdir: async () => true, locate: async (): Promise<undefined> => undefined, writeFile: async () => true, hasRoot: () => true },
}));
jest.mock('@apps/forge/combat-sim/ProjectTables', () => ({
  write: async (path: string, bytes: Uint8Array) => jest.requireMock<typeof import('@apps/forge/ProjectFileSystem')>('@apps/forge/ProjectFileSystem').ProjectFileSystem.writeFile(path, bytes),
  ProjectTables: class {},
}));
jest.mock('@apps/forge/spell-builder/copyModel', () => ({ readGameModel: jest.fn() }));
// The colors of pictures are looked at with the game's own.
jest.mock('@apps/forge/spell-designer/putTints', () => ({ coloredOf: async (): Promise<string[]> => [], putTints: async (): Promise<string[]> => [] }));

import * as KotOR from '@apps/forge/KotOR';
import { Quaternion, Vector3 } from '@math';
import { ProjectFileSystem } from '@apps/forge/ProjectFileSystem';
import { copyLayer } from '@apps/forge/spell-designer/copyLayer';
import { deleteLayer } from '@apps/forge/spell-designer/editLayers';
import { partsIn, type LayeredEffect } from '@apps/forge/spell-designer/layers';
import { changeSettings, goneAt, settingsFor, timesOf } from '@apps/forge/spell-designer/layerSettings';
import { emptyEffect, isBending, readValue } from '@apps/forge/spell-designer/parts';
import { valuesOf } from '@apps/forge/spell-designer/partValues';
import { asListed, forgePieces, movePiece } from '@apps/forge/spell-designer/pieces';
import { READY_MADE } from '@apps/forge/spell-designer/readyMade';
import { FORGE_PICTURES } from '@apps/forge/spell-designer/startEffect';
import { startFromStarter } from '@apps/forge/spell-designer/startFromStarter';
import { STARTERS } from '@apps/forge/spell-designer/starters';

const { OdysseyModelControllerType: Values, OdysseyModelEngine: Engine } = KotOR;
const ASSETS = path.resolve(__dirname, '../../../../assets/forge/effects');
const all = forgePieces(Engine.K1);
const named = (name: string) => all.find((piece) => piece.group && piece.name === name)!;
const ready = READY_MADE.flatMap(({ layers }) => layers.map(({ name }) => name));

function effectWith(...names: string[]): { model: KotOR.OdysseyModel; effect: LayeredEffect } {
  const model = emptyEffect('v_test', Engine.K1);
  const effect: LayeredEffect = { layers: [] };
  for (const name of names) copyLayer(named(name).from, named(name).layer, model, effect);
  return { model, effect };
}

describe('a ready-made layer', () => {
  it.each(ready)('%s is one layer, which ends by itself', (name) => {
    const { from, layer, pictures = [] } = named(name);
    expect(layer.type).not.toBe('special');
    const { starts, lasts } = timesOf(from, layer)!;
    expect(starts).toBe(0);
    expect(lasts).toBeGreaterThan(0.3);
    expect(goneAt(from, layer)).toBeLessThan(5);
    for (const picture of pictures) expect(FORGE_PICTURES.map((each) => each.name)).toContain(picture);
  });

  it('is the same again after it is written and read', () => {
    const { model, effect } = effectWith(...ready);
    const { mdl, mdx } = KotOR.OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false, game: model.engine });
    const copy = KotOR.OdysseyModel.FromBuffers(mdl, mdx, { preserveSourceBinary: false });
    expect([...copy.nodes.keys()]).toEqual([...model.nodes.keys()]);
    for (const layer of effect.layers) expect(partsIn(copy, layer).map((node) => node.name)).toEqual(partsIn(model, layer).map((node) => node.name));
  });

  it('draws only with pictures that both games or Forge have', () => {
    const own = new Set(FORGE_PICTURES.map(({ name }) => name));
    const games = new Set(['fx_dot01', 'fx_flare01', 'fx_flare02', 'fx_lightning', 'fx_white', 'fx_smoke', 'fx_star', 'fx_explode_01', 'fx_crystal01', 'fx_tex_13', 'm36_rock', 'null']);
    for (const name of ready) {
      const { from, layer, pictures = [] } = named(name);
      for (const part of partsIn(from, layer)) {
        const picture = valuesOf(from, part).picture?.toLowerCase();
        if (!picture) continue;
        if (own.has(picture)) expect(pictures).toContain(picture);
        else expect(games).toContain(picture);
      }
    }
  });
});

it('tilts a layer toward where it faces, round where it stands', () => {
  const { model, effect } = effectWith('Rune Circle');
  const [layer] = effect.layers;
  const circle = partsIn(model, layer).find(({ name }) => name.startsWith('circle'))!;
  const up = () => new Vector3(0, 0, 1).applyQuaternion(circle.quaternion);
  const turned = () => valuesOf(model, circle).changes.impact[Values.Orientation].map(({ x = 0, y = 0, z = 0, w = 1 }) => new Vector3(0, 0, 1).applyQuaternion(new Quaternion(x, y, z, w)));
  changeSettings(model, effect, layer, { tilt: 90 });
  // It goes on turning, now standing up.
  for (const way of [up(), ...turned()]) expect([way.x, way.y, way.z].map((value) => Number(value.toFixed(4)) + 0)).toEqual([0, 1, 0]);
  changeSettings(model, effect, layer, { turn: 90 });
  for (const way of [up(), ...turned()]) expect([way.x, way.y, way.z].map((value) => Number(value.toFixed(4)) + 0)).toEqual([-1, 0, 0]);
});

describe('shuffle', () => {
  const places = ({ model, effect }: ReturnType<typeof effectWith>) => partsIn(model, effect.layers[0]).map((node) => valuesOf(model, node));

  it('makes the same one for the same number, another for another, and goes back', () => {
    const made = effectWith('Explosion');
    const came = places(made);
    expect(settingsFor(made.model, made.effect.layers[0])).toContain('shuffle');
    changeSettings(made.model, made.effect, made.effect.layers[0], { shuffle: 5 });
    const five = places(made);
    expect(five).not.toEqual(came);
    changeSettings(made.model, made.effect, made.effect.layers[0], { shuffle: 6 });
    expect(places(made)).not.toEqual(five);
    changeSettings(made.model, made.effect, made.effect.layers[0], { shuffle: 5 });
    expect(places(made)).toEqual(five);
    changeSettings(made.model, made.effect, made.effect.layers[0], { shuffle: undefined });
    expect(places(made)).toEqual(came);
  });

  it('turns what goes round along with it, at the same distance', () => {
    const made = effectWith('Swirl');
    const far = () => places(made).map(({ place: [x, y] }) => Math.hypot(x, y));
    const [before, came] = [far(), places(made)];
    changeSettings(made.model, made.effect, made.effect.layers[0], { shuffle: 9 });
    far().forEach((value, i) => expect(value).toBeCloseTo(before[i], 4));
    expect(places(made).map(({ place }) => place)).not.toEqual(came.map(({ place }) => place));
  });
});

it('has a jet go further by being faster', () => {
  const { model, effect } = effectWith('Spray');
  const [layer] = effect.layers;
  const speed = () => readValue(model, partsIn(model, layer).find((node) => node.name.startsWith('breath'))!, Values.Velocity).rest![0];
  const was = speed();
  expect(settingsFor(model, layer)).toContain('length');
  changeSettings(model, effect, layer, { length: 2 });
  expect(speed()).toBeCloseTo(was * 2, 4);
});

it('bends only in an effect that has nothing else', () => {
  const model = emptyEffect('v_test', Engine.K1);
  const effect: LayeredEffect = { layers: [] };
  const bend = { ...named('Explosion').layer, type: 'bend' as const };
  const { from } = named('Explosion');
  const { name } = copyLayer(from, bend, model, effect);
  expect(isBending(model)).toBe(true);
  deleteLayer(model, effect, name);
  expect(isBending(model)).toBe(false);
  copyLayer(from, named('Explosion').layer, model, effect);
  copyLayer(from, bend, model, effect);
  expect(isBending(model)).toBe(false);
});

it('lists a piece under another type, until it is put back', () => {
  const kept = new Map<string, string>();
  const { localStorage } = globalThis;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value) } });
  try {
    const piece = all.find(({ name }) => name === 'Sparks')!;
    const listed = () => asListed([piece])[0];
    expect(listed()).toBe(piece);
    movePiece(piece, 'smoke');
    expect(listed()).toMatchObject({ type: 'smoke', ownType: 'spark', layer: { type: 'smoke' } });
    movePiece(listed(), 'spark');
    expect(listed()).toBe(piece);
    kept.set([...kept.keys()][0], 'not json');
    expect(listed()).toBe(piece);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: localStorage });
  }
});

describe('an effect to begin with', () => {
  const files = new Map<string, Uint8Array>();
  const { fetch } = globalThis;
  beforeEach(() => {
    files.clear();
    jest.spyOn(ProjectFileSystem, 'writeFile').mockImplementation(async (name: string, bytes: Uint8Array) => { files.set(name, bytes); return true; });
    globalThis.fetch = (async (url: string) => {
      const file = ['eclipse', 'pictures'].map((folder) => path.join(ASSETS, folder, path.basename(url))).find((each) => fs.existsSync(each))!;
      return { ok: true, arrayBuffer: async () => new Uint8Array(fs.readFileSync(file)).buffer };
    }) as unknown as typeof fetch;
  });
  afterEach(() => { jest.restoreAllMocks(); globalThis.fetch = fetch; });

  it.each(STARTERS.map((starter) => [starter.name, starter] as const))('%s opens with its layers', async (_, starter) => {
    const written = await startFromStarter(starter, [starter.model]);
    expect(written).toBe(`Override/${starter.model.slice(0, 14)}_2.mdl`);
    const model = KotOR.OdysseyModel.FromBuffers(files.get(written)!, files.get(written.replace('.mdl', '.mdx'))!, { preserveSourceBinary: false });
    const kept = [...files].find(([name]) => name.endsWith('.json') || name.includes('effect'))!;
    const { layers } = JSON.parse(new TextDecoder().decode(kept[1])) as LayeredEffect;
    expect(layers).toHaveLength(starter.layers.length);
    for (const { parts } of layers) for (const name of parts) expect(model.nodes.has(name.toLowerCase())).toBe(true);
    // None of them names a picture the project was not given.
    for (const { pictures = [] } of starter.layers.map(({ piece }) => all.find(({ name }) => name === piece)!)) for (const picture of pictures) expect(files.has(`Override/${picture}.tga`)).toBe(true);
  });
});
