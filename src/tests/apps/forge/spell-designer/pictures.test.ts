/**
 * Pictures made in Forge or brought into it, and how a part uses them.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@apps/forge/KotOR', () => jest.requireActual('./modelsOnly'));
jest.mock('@apps/forge/helpers/texturePreview', () => ({ tgaPreview: async () => ({ width: 1, height: 1, rgba: new Uint8Array(4) }) }));
jest.mock('@apps/forge/ProjectFileSystem', () => ({ ProjectFileSystem: { locate: async (): Promise<undefined> => undefined } }));
const written = new Map<string, Uint8Array>();
jest.mock('@apps/forge/combat-sim/ProjectTables', () => ({ write: async (path: string, bytes: Uint8Array) => { written.set(path, bytes); } }));

import * as KotOR from '@apps/forge/KotOR';
import { writePng } from '@apps/forge/image/pngIo';
import { ProjectFileSystem } from '@apps/forge/ProjectFileSystem';
import { canVary, drawPicture, FIRST_RECIPE, SHAPES, type PictureRecipe, type PictureShape } from '@apps/forge/spell-designer/drawPicture';
import { addEmitter, emptyEffect } from '@apps/forge/spell-designer/parts';
import { fitSize, freePictureName, isSeeThrough, nameFromFile, pictureNameProblem, picturesIn, readPicture, resize, savePicture, setSheet, sheetOf, usePictureIn } from '@apps/forge/spell-designer/pictures';

const { OdysseyModelControllerType: Values, OdysseyModelEngine: Engine } = KotOR as unknown as typeof import('./modelsOnly');
const shapes = Object.keys(SHAPES) as PictureShape[];
const recipe = (change: Partial<PictureRecipe>): PictureRecipe => ({ ...FIRST_RECIPE, size: 64, ...change });
const alphaAt = (pixels: Uint8Array, size: number, x: number, y: number): number => pixels[(y * size + x) * 4 + 3];

beforeEach(() => written.clear());
afterEach(() => { jest.restoreAllMocks(); });

describe('drawing a picture', () => {
  it.each(shapes)('fades a %s out before the edge of each picture of a sheet', (shape) => {
    for (const change of [{}, { soft: 1, thick: 1, uneven: 1 }, { soft: 0, thick: 0, uneven: 0.1 }]) {
      const pixels = drawPicture(recipe({ shape, across: 2, glows: false, ...change }));
      const side = canVary(recipe({ shape, ...change })) ? 32 : 64;
      let most = 0;
      for (let y = 0; y < 64; y++) {
        for (let x = 0; x < 64; x++) {
          const isBeside = x % side === 0 || x % side === side - 1;
          // A ribbon goes on from side to side.
          const isEdge = (isBeside && shape !== 'ribbon') || y % side === 0 || y % side === side - 1;
          const alpha = alphaAt(pixels, 64, x, y);
          if (isEdge) expect(alpha).toBeLessThanOrEqual(3);
          most = Math.max(most, alpha);
        }
      }
      expect(most).toBeGreaterThan(100);
    }
  });

  it('has the ends of a ribbon meet, so that it can flow for ever', () => {
    const size = 256;
    const pixels = drawPicture(recipe({ shape: 'ribbon', size, uneven: 1, glows: false }));
    for (let y = 0; y < size; y++) expect(Math.abs(alphaAt(pixels, size, 0, y) - alphaAt(pixels, size, size - 1, y))).toBeLessThan(25);
  });

  it('draws the same again from the same recipe, and another from another seed', () => {
    const smoke = recipe({ shape: 'smoke' });
    expect(drawPicture(smoke)).toEqual(drawPicture(smoke));
    expect(drawPicture(smoke)).not.toEqual(drawPicture({ ...smoke, seed: 2 }));
  });

  it('makes each picture of a sheet differ', () => {
    const pixels = drawPicture(recipe({ shape: 'smoke', across: 2 }));
    const part = (left: number, top: number): number[] => Array.from({ length: 32 * 32 }, (_, i) => pixels[((top + Math.floor(i / 32)) * 64 + left + (i % 32)) * 4]);
    const parts = [part(0, 0), part(32, 0), part(0, 32), part(32, 32)].map((each) => each.join());
    expect(new Set(parts).size).toBe(4);
  });

  it('is black where nothing is when it glows, and see-through there when it covers', () => {
    const colors = [[1, 0, 0], [1, 0.5, 0], [1, 1, 1]] as const;
    const glow = drawPicture(recipe({ colors }));
    expect([...glow.slice(0, 4)]).toEqual([0, 0, 0, 255]);
    const cover = drawPicture(recipe({ colors, glows: false }));
    expect([...cover.slice(0, 4)]).toEqual([255, 0, 0, 0]);
    const middle = (32 * 64 + 32) * 4;
    expect(cover[middle + 3]).toBe(255);
    expect(cover[middle + 2]).toBeGreaterThan(200);
  });

  it('points the first ray of a star up', () => {
    const pixels = drawPicture(recipe({ shape: 'star', points: 3, uneven: 0, soft: 0, glows: false }));
    expect(alphaAt(pixels, 64, 32, 14)).toBeGreaterThan(alphaAt(pixels, 64, 32, 50) * 4 + 20);
  });
});

describe('a picture from a file', () => {
  it('is read from a PNG, and nothing else but a TGA', async () => {
    const pixels = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(await readPicture(writePng(pixels, 2, 1), 'a.png')).toEqual({ width: 2, height: 1, pixels });
    await expect(readPicture(new Uint8Array([1, 2]), 'a.jpg')).rejects.toThrow('not a PNG');
  });

  it('gets sides the games can use', () => {
    expect(fitSize({ width: 300, height: 200 })).toEqual({ width: 256, height: 256 });
    expect(fitSize({ width: 5000, height: 1 })).toEqual({ width: 1024, height: 4 });
    expect(fitSize({ width: 128, height: 64 })).toEqual({ width: 128, height: 64 });
  });

  it('keeps its colour when resized, and takes none from what is see-through', () => {
    const flat = { width: 6, height: 5, pixels: new Uint8Array(120).map((_, i) => [10, 20, 30, 255][i % 4]) };
    for (const to of [{ width: 4, height: 4 }, { width: 8, height: 16 }]) {
      const { pixels } = resize(flat, to);
      expect(pixels).toHaveLength(to.width * to.height * 4);
      expect(pixels.every((value, i) => value === [10, 20, 30, 255][i % 4])).toBe(true);
    }
    // Red beside a green that can't be seen.
    const half = resize({ width: 2, height: 1, pixels: new Uint8Array([255, 0, 0, 255, 0, 255, 0, 0]) }, { width: 1, height: 1 });
    expect([...half.pixels]).toEqual([255, 0, 0, 128]);
    expect(isSeeThrough(half)).toBe(true);
    expect(isSeeThrough(flat)).toBe(false);
  });

  it('gets a name the games can use', () => {
    expect(nameFromFile('My Smoke (final).PNG')).toBe('my_smoke_final');
    expect(nameFromFile('???.png')).toBe('fx_picture');
    expect(nameFromFile('a very long name for it.png')).toBe('a_very_long_name');
    const game = new Set(['fx_smoke']);
    expect(pictureNameProblem('FX_Smoke', game)).toContain('game has');
    expect(pictureNameProblem('fx smoke', game)).toContain('letters');
    expect(pictureNameProblem('fx_mine', game)).toBeUndefined();
    expect(freePictureName('fx_mine', new Set(['fx_mine', 'fx_mine_2']))).toBe('fx_mine_3');
  });
});

describe('saving a picture', () => {
  const picture = { width: 1, height: 1, pixels: new Uint8Array([200, 100, 50, 128]) };

  it('says how it blends, and turns what is see-through black in one that glows', async () => {
    await savePicture('FX_Mine', 'glows', picture);
    expect(new TextDecoder().decode(written.get('Override/fx_mine.txi'))).toBe('blending additive\n');
    expect([...written.get('Override/fx_mine.tga')!.slice(18)]).toEqual([25, 50, 100]);
    await savePicture('fx_mine', 'covers', picture);
    expect([...written.get('Override/fx_mine.tga')!.slice(18)]).toEqual([50, 100, 200, 128]);
  });

  it('goes over the one that is there, but not beside one that would be shown instead', async () => {
    const there = new Map([['fx_mine.tga', 'art/fx_mine.tga']]);
    jest.spyOn(ProjectFileSystem, 'locate').mockImplementation(async (name: string) => there.get(name));
    await savePicture('fx_mine', 'covers', picture);
    expect([...written.keys()].sort()).toEqual(['Override/fx_mine.txi', 'art/fx_mine.tga']);
    written.clear();
    there.set('fx_mine.tpc', 'Override/fx_mine.tpc');
    await expect(savePicture('fx_mine', 'covers', picture)).rejects.toThrow('fx_mine.tpc');
    expect(written.size).toBe(0);
  });
});

describe('the picture of a part', () => {
  const make = () => {
    const model = emptyEffect('v_test', Engine.K1);
    return { model, emitter: addEmitter(model, model.rootNode, 'sparks', { updateMode: 'Fountain' }) };
  };
  const rest = (emitter: KotOR.OdysseyModelNodeEmitter, type: number): number | undefined => emitter.controllers.get(type)?.data[0].value;

  it('brings its look and its sheet', () => {
    const { emitter } = make();
    usePictureIn(emitter, { name: 'FX_Mine', look: 'covers', columns: 4, rows: 2 });
    expect([emitter.textureResRef, emitter.blendMode, sheetOf(emitter)]).toEqual(['fx_mine', 'Normal', { columns: 4, rows: 2 }]);
    expect([rest(emitter, Values.FrameStart), rest(emitter, Values.FrameEnd), emitter.flags.isRandom]).toEqual([0, 7, true]);
    // One picture again: none of the sheet is left.
    usePictureIn(emitter, { name: 'fx_dot', look: 'glows', columns: 1, rows: 1 });
    expect([emitter.blendMode, sheetOf(emitter), rest(emitter, Values.FrameEnd), emitter.flags.isRandom]).toEqual(['Lighten', { columns: 1, rows: 1 }, 0, false]);
  });

  it('leaves alone what is not known of it', () => {
    const { emitter } = make();
    setSheet(emitter, { columns: 4, rows: 4 });
    KotOR.setEmitterFlag(emitter, KotOR.OdysseyModelEmitterFlag.RANDOM, false);
    usePictureIn(emitter, { name: 'fx_other' });
    expect([sheetOf(emitter), emitter.blendMode]).toEqual([{ columns: 4, rows: 4 }, 'Lighten']);
    // Going through them in order was chosen, and another sheet does not undo that.
    setSheet(emitter, { columns: 2, rows: 4 });
    expect([rest(emitter, Values.FrameEnd), emitter.flags.isRandom]).toEqual([7, false]);
  });

  it('is found in the models that draw with it, with its sheet and its look', () => {
    const [one, two] = [make(), make()];
    usePictureIn(one.emitter, { name: 'fx_smoke', look: 'covers', columns: 4, rows: 4 });
    usePictureIn(two.emitter, { name: 'FX_SMOKE' });
    addEmitter(two.model, two.model.rootNode, 'none', { updateMode: 'Fountain', textureResRef: 'NULL' });
    const found = picturesIn([{ name: 'v_one', model: one.model }, { name: 'v_two', model: two.model }]);
    expect([...found.values()]).toEqual([{ name: 'fx_smoke', look: 'covers', columns: 4, rows: 4, usedBy: ['v_one', 'v_two'] }]);
  });
});
