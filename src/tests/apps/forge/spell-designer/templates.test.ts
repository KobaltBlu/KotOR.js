/**
 * Layers kept as templates: what goes into their file, and how they come into another project.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

type Files = Map<string, Uint8Array>;
const mockProject = { files: new Map() as Files, root: 'one' };
const mockLoose = new Map<string, Uint8Array>();
const mockGame = { texture: ['fx_flare', 'fx_old'], mdl: ['v_gamechunk'] } as Record<string, string[]>;
jest.mock('@apps/forge/KotOR', () => {
  const real = jest.requireActual<typeof import('./modelsOnly')>('./modelsOnly');
  const nameOf = (type: number, name: string) => `${name}.${Object.entries(real.ResourceTypes).find(([, each]) => each === type)?.[0]}`;
  return {
    ...real, GameState: { GameKey: 'KOTOR' }, GameEngineType: { TSL: 'TSL' }, GpuAreaView: {},
    ResourceLoader: { hasOverrideFile: (type: number, name: string) => mockLoose.has(nameOf(type, name)), loadResource: async (type: number, name: string) => mockLoose.get(nameOf(type, name)) },
  };
});
jest.mock('@apps/forge/ProjectFileSystem', () => ({
  ProjectFileSystem: {
    get rootDirectoryPath() { return mockProject.root; },
    locate: async (name: string) => [...mockProject.files.keys()].find((path) => path.endsWith(`/${name}`)),
    readFile: async (path: string) => mockProject.files.get(path),
    unlink: async (path: string) => mockProject.files.delete(path),
  },
}));
jest.mock('@apps/forge/combat-sim/ProjectTables', () => ({ write: async (path: string, bytes: Uint8Array) => { mockProject.files.set(path, bytes); } }));
jest.mock('@apps/forge/states/modal/ModalResRefBrowserState', () => ({ listDirectoryResrefs: async (): Promise<string[]> => [], ModalResRefBrowserState: { loadKeyResrefs: (kind: string) => mockGame[kind] } }));
jest.mock('@apps/forge/spell-builder/copyModel', () => ({}));

import { strToU8, unzipSync, zipSync } from 'fflate';
import * as KotOR from '@apps/forge/KotOR';
import { copyLayer } from '@apps/forge/spell-designer/copyLayer';
import { findLayers, type Layer } from '@apps/forge/spell-designer/layers';
import { emptyEffect, partsOf, picturesOf } from '@apps/forge/spell-designer/parts';
import { ECLIPSE } from '@apps/forge/spell-designer/startEffect';
import { freeTemplateName, readTemplate, writeTemplate, type KeptTemplate, type Template } from '@apps/forge/spell-designer/templates';
import { missingFor, onlyLayer, openTemplate, putTemplate, takeBack, takeTemplate } from '@apps/forge/spell-designer/useTemplate';

const bytes = (text: string) => strToU8(text);
const eclipse = () => KotOR.parseOdysseyModelAscii(ECLIPSE.model);
const emitters = (model: KotOR.OdysseyModel) => partsOf(model).map(({ node }) => node as KotOR.OdysseyModelNodeEmitter).filter(({ textureResRef }) => textureResRef);

/** A template of a layer of Eclipse that draws with a picture of its own. */
async function make(change?: (model: KotOR.OdysseyModel) => void): Promise<{ template: Template; picture: string }> {
  const model = eclipse();
  const layers = findLayers(model);
  const layer = layers.find(({ name }) => {
    const alone = onlyLayer(eclipse(), layers, name);
    return emitters(alone.model).length && picturesOf(alone.model).length === 1;
  })!;
  const alone = onlyLayer(model, layers, layer.name);
  change?.(alone.model);
  return { template: await takeTemplate(alone.model, alone.layer, 'Mine'), picture: picturesOf(alone.model)[0] };
}

describe('a template', () => {
  beforeEach(() => {
    KotOR.GameState.GameKey = 'KOTOR' as never;
    mockLoose.clear();
    mockProject.root = 'one';
    mockProject.files = new Map(ECLIPSE.pictures.flatMap(({ name }): [string, Uint8Array][] => [[`Override/${name}.tga`, bytes(`${name} picture`)], [`Override/${name}.txi`, bytes('blending additive')]]));
  });

  it('has one layer and the pictures of that, and is the same once read back', async () => {
    const { template, picture } = await make();
    expect(Object.keys(template.files).sort()).toEqual([`${picture}.tga`, `${picture}.txi`]);
    expect(template.needs).toEqual([]);
    const back = readTemplate(writeTemplate({ ...template, still: bytes('webp') }));
    expect(back).toEqual({ ...template, still: bytes('webp') });
    const { from, layer } = openTemplate(back);
    expect(picturesOf(from)).toEqual([picture]);
    const model = emptyEffect('v_new', from.engine);
    const effect = { layers: [] as Layer[] };
    expect(copyLayer(from, layer, model, effect).name).toBe('Mine');
    expect(partsOf(model).length).toBeGreaterThan(0);
  });

  it('keeps what was changed on its layer', async () => {
    const { template } = await make((model) => { emitters(model)[0].gridX = 7; });
    expect(emitters(openTemplate(template).from)[0].gridX).toBe(7);
  });

  it('names what it uses of the game, and says what the other game lacks', async () => {
    const { template } = await make((model) => { for (const each of emitters(model)) each.textureResRef = 'fx_old'; });
    expect(template.files).toEqual({});
    expect(template.needs).toEqual(['fx_old']);
    expect(missingFor(template)).toEqual([]);
    const { texture } = mockGame;
    mockGame.texture = ['fx_flare'];
    expect(missingFor(template)).toEqual(['fx_old']);
    mockGame.texture = texture;
  });

  it('carries pictures that only the Override folder of the game has', async () => {
    mockLoose.set('fx_mod.tga', bytes('from a mod'));
    const { template } = await make((model) => { for (const each of emitters(model)) each.textureResRef = 'fx_mod'; });
    expect(Object.keys(template.files)).toEqual(['fx_mod.tga']);
  });

  it('comes into an empty project with its pictures, which go again when nobody adds it', async () => {
    const { template, picture } = await make();
    mockProject.files = new Map();
    const { put, uses } = await putTemplate(template);
    expect([...mockProject.files.keys()].sort()).toEqual([`Override/${picture}.tga`, `Override/${picture}.txi`]);
    expect(uses).toEqual([picture]);
    await takeBack(put, (name) => name === picture);
    expect(mockProject.files.size).toBe(2);
    // The same place in another project is not its own.
    mockProject.root = 'two';
    await takeBack(put);
    expect(mockProject.files.size).toBe(2);
    mockProject.root = 'one';
    await takeBack(put);
    expect(mockProject.files.size).toBe(0);
  });

  it('uses a picture that is there already, and leaves another by that name as it is', async () => {
    const { template, picture } = await make();
    expect((await putTemplate(template)).put).toEqual([]);

    const other = bytes('something else');
    mockProject.files = new Map([[`Override/${picture}.tga`, other]]);
    const { from, put } = await putTemplate(template);
    expect(put.map(({ path }) => path).sort()).toEqual([`Override/${picture}_2.tga`, `Override/${picture}_2.txi`]);
    expect(mockProject.files.get(`Override/${picture}.tga`)).toBe(other);
    expect(picturesOf(from)).toEqual([`${picture}_2`]);
    // The second time it finds the one from the first.
    const again = await putTemplate(template);
    expect(again.put).toEqual([]);
    expect(picturesOf(again.from)).toEqual([`${picture}_2`]);
  });

  it('does not put a picture over one of the game', async () => {
    mockProject.files.set('Override/fx_old.tga', bytes('drawn over'));
    const { template } = await make((model) => { for (const each of emitters(model)) each.textureResRef = 'fx_old'; });
    mockProject.files = new Map();
    const { from } = await putTemplate(template);
    expect([...mockProject.files.keys()]).toEqual(['Override/fx_old_2.tga']);
    expect(picturesOf(from)).toEqual(['fx_old_2']);
  });

  it('brings the models it throws, and their pictures, under other names when those are taken', async () => {
    const rock = eclipse();
    KotOR.renameModel(rock, 'v_rock');
    const { mdl, mdx } = KotOR.OdysseyModelBinaryWriter.write(rock, { preferSourceMdl: false, game: rock.engine });
    mockProject.files.set('Override/v_rock.mdl', mdl).set('Override/v_rock.mdx', mdx);
    const { template } = await make((model) => { emitters(model)[0].chunkResRef = 'v_rock'; });
    expect(Object.keys(template.files)).toEqual(expect.arrayContaining(['v_rock.mdl', 'v_rock.mdx', ...ECLIPSE.pictures.map(({ name }) => `${name}.tga`)]));

    mockProject.files = new Map([['Override/v_rock.mdl', bytes('another rock')], ['Override/fx_eclmote.tga', bytes('another mote')]]);
    const { from } = await putTemplate(template);
    expect(emitters(from).some(({ chunkResRef }) => chunkResRef === 'v_rock_2')).toBe(true);
    const thrown = KotOR.OdysseyModel.FromBuffers(mockProject.files.get('Override/v_rock_2.mdl')!, mockProject.files.get('Override/v_rock_2.mdx')!, { preserveSourceBinary: false });
    expect(picturesOf(thrown)).toContain('fx_eclmote_2');
    expect(picturesOf(thrown)).not.toContain('fx_eclmote');
    const files = mockProject.files.size;
    await putTemplate(template);
    expect(mockProject.files.size).toBe(files);
  });

  it('goes from one game into the other', async () => {
    const { template } = await make();
    KotOR.GameState.GameKey = 'TSL' as never;
    const { from, layer } = openTemplate(template);
    // What is copied out of it is written as the rest of the effect is.
    const model = emptyEffect('v_new', from.engine);
    copyLayer(from, layer, model, { layers: [] });
    const { mdl, mdx } = KotOR.OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false, game: from.engine });
    expect(picturesOf(KotOR.OdysseyModel.FromBuffers(mdl, mdx))).toEqual(picturesOf(from));
    expect(from.engine).toBe(KotOR.OdysseyModelEngine.K2);
    expect(emitters(from)[0].gridX).toBe(emitters(KotOR.OdysseyModel.FromBuffers(template.mdl, template.mdx))[0].gridX);
  });

  it('is refused with a reason when its file is not right', async () => {
    const { template } = await make();
    const inside = unzipSync(writeTemplate(template));
    const about = JSON.parse(new TextDecoder().decode(inside['template.json']));
    const withAbout = (change: object) => zipSync({ ...inside, 'template.json': strToU8(JSON.stringify({ ...about, ...change })) });
    expect(() => readTemplate(bytes('not a zip'))).toThrow('not a layer template');
    expect(() => readTemplate(zipSync({ 'a.txt': bytes('a') }))).toThrow('not a layer template');
    expect(() => readTemplate(withAbout({ version: 2 }))).toThrow('newer Forge');
    for (const change of [{ version: 0 } as object, { name: ' ' }, { game: 'K3' }, { type: 'toString' }, { parts: [] }, { needs: 'x' }]) expect(() => readTemplate(withAbout(change))).toThrow('missing or can\'t be read');
    for (const name of ['../evil.tga', 'sub/a.tga', 'run.exe']) expect(() => readTemplate(zipSync({ ...inside, [`files/${name}`]: bytes('x') }))).toThrow('does not need');
    expect(() => openTemplate({ ...template, layer: { ...template.layer, parts: ['gone'] } })).toThrow('parts missing');
  });

  it('gets a free name beside others', () => {
    const all = [{ name: 'Smoke' }, { name: 'smoke 2' }] as KeptTemplate[];
    expect(freeTemplateName('Fire', all)).toBe('Fire');
    expect(freeTemplateName('SMOKE', all)).toBe('SMOKE 3');
    const long = 'x'.repeat(40);
    expect(freeTemplateName(long, [{ name: long }] as KeptTemplate[])).toHaveLength(40);
  });
});
