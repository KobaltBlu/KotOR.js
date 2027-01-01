/**
 * Sharp Text: letters from font files over the games' own font sheets.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const sheets = new Map<string, any>();
const paintFontSheet = jest.fn((..._args: any[]) => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 }));
jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/gui/screenTextScale', () => ({ finerFontPicture: (): null => null }));
jest.mock('@engine/render/gpu/GpuTextureCache', () => ({ loadFontSheet: async (name: string) => sheets.get(name) ?? null }));
jest.mock('@engine/gui/realFontPainter', () => ({ ...(jest.requireActual('@engine/gui/realFontPainter') as object), paintFontSheet }));

import { GUI_IMAGES } from '@engine/gui/GUIDrawState';
import { coverInk, fontCell, isBlank, isLetter, letterFor, measureInk, placeGlyph, rowsOverrun, takeApart, type FontSheet } from '@engine/gui/realFontPainter';
import { windows1252Byte } from '@core/binary/windows1252';

/** A one-cell sheet from rows of alpha digits, top row first (9 is solid). */
function sheetOf(rows: string[]): FontSheet {
  const width = rows[0].length, height = rows.length, rgba = new Uint8Array(width * height * 4);
  rows.forEach((row, y) => [...row].forEach((c, x) => { rgba[((height - 1 - y) * width + x) * 4 + 3] = Math.round(Number(c) * 255 / 9); }));
  return { width, height, rgba, upperLeft: [{ x: 0, y: 1 }], lowerRight: [{ x: 1, y: 0 }] };
}

describe('letters over the original sheet', () => {
  it('finds a cell from the TXI corners, v running up', () => {
    const sheet = { width: 256, height: 256, rgba: new Uint8Array(0), upperLeft: [{ x: 16 / 256, y: 1 - 64 / 256 }], lowerRight: [{ x: 30 / 256, y: 1 - 80 / 256 }] };
    expect(fontCell(sheet, 0)).toEqual({ x: 16, y: 64, w: 14, h: 16 });
    expect(fontCell(sheet, 1)).toBeNull();
  });

  it('measures ink to a part of a pixel', () => {
    const sheet = sheetOf(['000000', '000000', '039960', '099990', '099990', '000000']);
    const ink = measureInk(sheet, { x: 0, y: 0, w: 6, h: 6 })!;
    expect(ink).toEqual({ left: 1, right: 5, top: 2, bottom: 5 });
    const soft = measureInk(sheetOf(['0000', '0330', '0990', '0990', '0000']), { x: 0, y: 0, w: 4, h: 5 })!;
    expect(soft.top).toBeCloseTo(2 - 3 / 9, 2);
  });

  it('leaves out a row that belongs to the letter above or below', () => {
    const ink = measureInk(sheetOf(['9900', '0000', '0990', '0990', '0000', '0009']), { x: 0, y: 0, w: 4, h: 6 })!;
    expect(ink).toEqual({ left: 1, right: 3, top: 2, bottom: 4 });
  });

  it('keeps every letter inside its cell and on the baseline', () => {
    const cell = { x: 0, y: 0, w: 12, h: 16 }, ink = { left: 0, right: 11, top: 5, bottom: 14 };
    for (const reach of [
      { left: 0, right: 40, ascent: 36, descent: 0 },
      { left: 3, right: 90, ascent: 80, descent: 20 },
      { left: -2, right: 6, ascent: 10, descent: 0 },
    ]) {
      const at = placeGlyph(cell, ink, 14, reach, 4);
      expect(at.y).toBe(56);
      expect(at.x - reach.left * at.scaleX).toBeGreaterThanOrEqual(-1e-9);
      expect(at.x + reach.right * at.scaleX).toBeLessThanOrEqual(ink.right * 4 + 1e-9);
      expect(at.y - reach.ascent * at.scaleY).toBeGreaterThanOrEqual(-1e-9);
      expect(at.y + reach.descent * at.scaleY).toBeLessThanOrEqual(cell.h * 4 + 1e-9);
      expect(at.scaleX).toBeLessThanOrEqual(1.25);
    }
  });

  it('makes capitals taller without leaving the baseline or the cell', () => {
    const cell = { x: 0, y: 0, w: 12, h: 16 }, ink = { left: 0, right: 10, top: 4, bottom: 14 };
    const at = placeGlyph(cell, ink, 14, { left: 0, right: 40, ascent: 40, descent: 0 }, 4, 1.1);
    expect(at).toMatchObject({ y: 56, scaleY: 1.1 });
    expect(placeGlyph(cell, ink, 14, { left: 0, right: 40, ascent: 54, descent: 0 }, 4, 1.1).scaleY).toBeCloseTo(56 / 54);
  });

  it('stretches a sign over all of the original ink, either way up', () => {
    const ink = { left: 1, right: 11, top: 3, bottom: 13 }, reach = { left: -2, right: 30, ascent: 25, descent: -5 };
    for (const flip of [false, true]) {
      const at = coverInk(ink, reach, 4, flip);
      expect(at.x - reach.left * at.scaleX).toBeCloseTo(4);
      expect(at.x + reach.right * at.scaleX).toBeCloseTo(44);
      const ends = [at.y - reach.ascent * at.scaleY, at.y + reach.descent * at.scaleY];
      expect(Math.min(...ends)).toBeCloseTo(12);
      expect(Math.max(...ends)).toBeCloseTo(52);
      expect(Math.sign(at.scaleY)).toBe(flip ? -1 : 1);
    }
  });

  it('skips ink run over from the letter above a sign, and only that', () => {
    const over = (rows: string[]) => rowsOverrun(sheetOf(rows), { x: 0, y: 0, w: rows[0].length, h: rows.length });
    expect(over(['0990', '0090', '0000', '9009', '0990', '9009'])).toBe(2);
    expect(over(['0990', '9009', '0000', '0000', '0000', '0000'])).toBe(0);
    expect(over(['0000', '0990', '0000', '9999', '0000', '0990'])).toBe(0);
    expect(over(['0990', '0990', '0990', '0990', '0000', '0990'])).toBe(0);
  });

  it('tells letters from signs and takes accents off', () => {
    expect([...'AzÉß19'].every(isLetter)).toBe(true);
    expect([...'+-.@|©²½ª'].some(isLetter)).toBe(false);
    expect(takeApart('É')).toEqual({ base: 'E', sign: '´', flip: false, place: 'above' });
    expect(takeApart('Š')).toEqual({ base: 'S', sign: 'ˆ', flip: true, place: 'above' });
    expect(takeApart('Ç')).toEqual({ base: 'C', sign: '¸', flip: false, place: 'below' });
    expect(takeApart('Ø')).toEqual({ base: 'O', sign: '/', flip: false, place: 'across' });
    for (const char of ['A', '+', 'Æ', '½']) expect(takeApart(char)).toBeNull();
    expect(letterFor(0xAA, true)).toEqual({ char: 'A', small: true });
  });

  it('leaves only the spaces empty', () => {
    expect(Array.from({ length: 256 }, (_, code) => code).filter(isBlank)).toEqual([0x20, 0xA0]);
  });

  it('keeps pad buttons and unused codes, and draws lower case as small capitals', () => {
    for (const code of [0x00, 0x10, 0x16, 0x20, 0x7F, 0x81, 0xA0]) expect(letterFor(code, true)).toBeNull();
    expect(letterFor(0x61, true)).toEqual({ char: 'A', small: true });
    expect(letterFor(0x61, false)).toEqual({ char: 'a', small: false });
    expect(letterFor(0x41, true)).toEqual({ char: 'A', small: false });
    expect(letterFor(0xE9, true)).toEqual({ char: 'É', small: true });
    expect(letterFor(0xFF, true)).toEqual({ char: 'Ÿ', small: true });
    expect(letterFor(0xB5, true)).toEqual({ char: 'µ', small: false });
    expect(letterFor(windows1252Byte('ƒ'.charCodeAt(0)), true)).toEqual({ char: 'ƒ', small: false });
    expect(letterFor(0xDF, true)).toEqual({ char: 'ß', small: true });
  });
});

describe('picking the sheet', () => {
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  let loads = true;
  const load = async () => {
    jest.resetModules();
    const module = await import('@engine/render/gpu/realFontSheets');
    const images = (await import('@engine/gui/GUIDrawState')).GUI_IMAGES;
    module.registerRealFont('bold', 'bold.woff2');
    return { ...module, images };
  };
  /** Bytes that hash to 14deed22, the games' body text sheet. */
  const STOCK = new Uint8Array([2, 43, 60, 162, 150]);

  beforeEach(() => {
    loads = true;
    sheets.clear();
    paintFontSheet.mockClear();
    GUI_IMAGES.clear();
    (globalThis as any).document = { fonts: { add: (): void => undefined } };
    (globalThis as any).FontFace = class { load(): Promise<unknown> { return loads ? Promise.resolve(this) : Promise.reject(new Error('gone')); } };
  });

  it('hashes with FNV-1a', async () => {
    const { sheetHash } = await load();
    expect(sheetHash(new Uint8Array([]))).toBe('811c9dc5');
    expect(sheetHash(new TextEncoder().encode('a'))).toBe('e40c292c');
  });

  it('never paints over a sheet that is not the games own', async () => {
    const { realFontPicture } = await load();
    sheets.set('fnt_d16x16b', { stored: new Uint8Array([1, 2, 3]) });
    const ready = jest.fn(async (): Promise<void> => undefined);
    realFontPicture('fnt_d16x16b', 2, ready);
    await settle();
    expect(realFontPicture('fnt_d16x16b', 2, ready)).toBeNull();
    expect(paintFontSheet).not.toHaveBeenCalled();
    expect(ready).not.toHaveBeenCalled();
  });

  it('draws the original at its own size, for the console, and until the new sheet is up', async () => {
    const { realFontPicture, images } = await load();
    sheets.set('fnt_d16x16b', { stored: STOCK });
    let up: () => void = () => undefined;
    const ready = () => new Promise<void>((resolve) => { up = resolve; });
    expect(realFontPicture('fnt_d16x16b', 1, ready)).toBeNull();
    expect(realFontPicture('fnt_console', 2, ready)).toBeNull();
    await settle();
    expect(paintFontSheet).not.toHaveBeenCalled();

    expect(realFontPicture('fnt_d16x16b', 1.5, ready)).toBeNull();
    await settle();
    expect(images.get('__font_fnt_d16x16b')?.oneLevel).toBe(true);
    expect(realFontPicture('fnt_d16x16b', 1.5, ready)).toBeNull();
    up();
    await settle();
    expect(realFontPicture('fnt_d16x16b', 1.5, ready)).toBe('__font_fnt_d16x16b');
    expect(realFontPicture('fnt_d16x16b', 1, ready)).toBeNull();
    expect(paintFontSheet).toHaveBeenCalledTimes(1);
  });

  it('falls back to the original when the font file does not load', async () => {
    const { realFontPicture } = await load();
    loads = false;
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    sheets.set('fnt_d16x16b', { stored: STOCK });
    realFontPicture('fnt_d16x16b', 2, async (): Promise<void> => undefined);
    await settle();
    expect(realFontPicture('fnt_d16x16b', 2, async (): Promise<void> => undefined)).toBeNull();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
