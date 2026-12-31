/**
 * The shapes pictures are drawn from, kept in the project to be changed and drawn again.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const files = new Map<string, Uint8Array>();
const fileName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
jest.mock('@apps/forge/KotOR', () => ({ ...(jest.requireActual('./modelsOnly') as object), ResourceLoader: {}, GpuAreaView: {} }));
jest.mock('@apps/forge/helpers/texturePreview', () => ({}));
jest.mock('@apps/forge/ProjectFileSystem', () => ({
  ProjectFileSystem: {
    locate: async (name: string) => [...files.keys()].find((path) => fileName(path) === name.toLowerCase()),
    readFile: async (path: string) => files.get(path),
    places: async () => new Map([...files.keys()].map((path) => [fileName(path), path])),
  },
}));
jest.mock('@apps/forge/combat-sim/ProjectTables', () => ({ write: async (path: string, bytes: Uint8Array) => { files.set(path, bytes); } }));

import { drawPicture, FIRST_RECIPE, SHAPES, type PictureRecipe, type PictureShape } from '@apps/forge/spell-designer/drawPicture';
import type { PictureLook } from '@apps/forge/spell-designer/pictures';
import { loadShape, onPictureSaved, readShape, saveToProject, shapeNames, writeShape } from '@apps/forge/spell-designer/shapes';

const SMOKE: PictureRecipe = {
  ...FIRST_RECIPE, shape: 'smoke', size: 64, soft: 0.35, uneven: 0.85, seed: 7, across: 2, colors: [[0, 64 / 255, 1], [128 / 255, 1, 0], [1, 1, 1]], glows: false,
};
const save = (name: string, recipe: PictureRecipe, look: PictureLook = 'covers') =>
  saveToProject(name, look, { width: recipe.size, height: recipe.size, pixels: drawPicture(recipe) }, recipe);
const text = (path: string): string => new TextDecoder().decode(files.get(path));

beforeEach(() => files.clear());

describe('the file of a shape', () => {
  it.each(Object.keys(SHAPES) as PictureShape[])('gives back a %s that draws the same picture', (shape) => {
    for (const glows of [true, false]) {
      const recipe = { ...SMOKE, shape, glows };
      const back = readShape(writeShape({ recipe, look: glows ? 'glows' : 'covers' }));
      expect(back.recipe).toEqual(recipe);
      expect(drawPicture(back.recipe)).toEqual(drawPicture(recipe));
    }
  });

  it('keeps hard edges, which are not a glow', () => {
    expect(readShape(writeShape({ recipe: SMOKE, look: 'hard' }))).toMatchObject({ look: 'hard', recipe: { glows: false } });
  });

  it('says what is wrong with it', () => {
    const file = JSON.parse(writeShape({ recipe: SMOKE, look: 'covers' }));
    const read = (change: object) => () => readShape(JSON.stringify({ ...file, ...change }));
    expect(() => readShape('{')).toThrow('not JSON');
    expect(() => readShape('[]')).toThrow('no shape');
    expect(read({ version: 2 })).toThrow('newer Forge');
    expect(read({ shape: 'cube' })).toThrow('one of dot, ring');
    expect(read({ size: 100 })).toThrow('"size"');
    expect(read({ soft: 1.5 })).toThrow('"soft" has to be a number from 0 to 1');
    expect(read({ seed: 1.5 })).toThrow('whole number');
    expect(read({ look: undefined })).toThrow('"look"');
    expect(read({ colors: { ...file.colors, middle: 'red' } })).toThrow('middle color');
    expect(read({ colors: undefined })).toThrow('faint color');
  });
});

describe('a shape in the project', () => {
  it('is kept beside its picture, and opened, changed and drawn again', async () => {
    await save('FX_Mine', SMOKE);
    expect([...files.keys()].sort()).toEqual(['Override/fx_mine.shape', 'Override/fx_mine.tga', 'Override/fx_mine.txi']);
    expect([...await shapeNames()]).toEqual(['fx_mine']);
    const open = (await loadShape('fx_mine'))!;
    expect(open).toMatchObject({ name: 'fx_mine', look: 'covers', recipe: SMOKE, isOutdated: false });

    const before = files.get('Override/fx_mine.tga')!;
    await save('fx_mine', { ...open.recipe, seed: 8 });
    expect(files.get('Override/fx_mine.tga')).not.toEqual(before);
    expect(files.size).toBe(3);
    expect(await loadShape('fx_mine')).toMatchObject({ recipe: { seed: 8 }, isOutdated: false });
  });

  it('stays where it was moved to', async () => {
    await save('fx_mine', SMOKE);
    files.set('art/fx_mine.shape', files.get('Override/fx_mine.shape')!);
    files.delete('Override/fx_mine.shape');
    await save('fx_mine', { ...SMOKE, seed: 9 });
    expect(files.has('Override/fx_mine.shape')).toBe(false);
    expect(JSON.parse(text('art/fx_mine.shape')).seed).toBe(9);
  });

  it('knows when its picture was changed by something else', async () => {
    await save('fx_mine', SMOKE);
    const shape = text('Override/fx_mine.shape');
    // One brought in from a file goes over the picture, and leaves the shape alone.
    await saveToProject('fx_mine', 'covers', { width: 1, height: 1, pixels: new Uint8Array(4) });
    expect(text('Override/fx_mine.shape')).toBe(shape);
    expect((await loadShape('fx_mine'))!.isOutdated).toBe(true);
    // One that is gone is only drawn again.
    files.delete('Override/fx_mine.tga');
    expect((await loadShape('fx_mine'))!.isOutdated).toBe(false);
    expect(await loadShape('fx_other')).toBeUndefined();
  });

  it('tells whoever shows the picture, until they stop listening', async () => {
    const heard: string[] = [];
    const stop = onPictureSaved((name) => heard.push(name));
    await save('FX_Mine', SMOKE);
    stop();
    await save('fx_mine', SMOKE);
    expect(heard).toEqual(['fx_mine']);
  });
});
