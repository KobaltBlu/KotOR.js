/**
 * A font cell counts as drawable only when it has ink.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { PixelFormat } from '@core/enums/graphics/tpc/PixelFormat';
import { fontGlyphCoverage, fontSheetPixels, glyphHasInk } from '@engine/gui/keyboard/fontGlyphCoverage';

/** 8x8 RGBA sheet of four 4x4 cells; `inked` lists the cells (0..3, row-major from the bottom) with ink. */
function sheet(inked: number[]): Uint8Array {
  const px = new Uint8Array(8 * 8 * 4);
  for(const cell of inked){
    const cx = (cell % 2) * 4;
    const cy = Math.floor(cell / 2) * 4;
    // One pixel of ink in the middle of the cell.
    const i = ((cy + 2) * 8 + cx + 2) * 4;
    px[i] = px[i + 1] = px[i + 2] = 255;
    px[i + 3] = 255;
  }
  return px;
}

/** UVs for cell `n`, with v = 1 at the top as the font TXIs give them. */
function cellUV(n: number) {
  const x = (n % 2) * 0.5;
  const yBottom = Math.floor(n / 2) * 0.5;
  return { ul: { x, y: yBottom + 0.5 }, lr: { x: x + 0.5, y: yBottom } };
}

describe('glyphHasInk', () => {
  it('finds ink in a cell and none in an empty one', () => {
    const px = sheet([1, 2]);
    expect(glyphHasInk(px, 8, 8, cellUV(0))).toBe(false);
    expect(glyphHasInk(px, 8, 8, cellUV(1))).toBe(true);
    expect(glyphHasInk(px, 8, 8, cellUV(2))).toBe(true);
    expect(glyphHasInk(px, 8, 8, cellUV(3))).toBe(false);
  });

  it('ignores faint alpha', () => {
    const px = sheet([]);
    px[((2 * 8) + 2) * 4 + 3] = 10;
    expect(glyphHasInk(px, 8, 8, cellUV(0))).toBe(false);
  });
});

describe('fontSheetPixels', () => {
  it('passes RGBA through', () => {
    const px = sheet([0]);
    expect(fontSheetPixels(PixelFormat.R8G8B8A8, px, 8, 8)).toBe(px);
  });

  it('takes ink from brightness when there is no alpha', () => {
    const rgb = new Uint8Array(2 * 1 * 3);
    rgb[3] = 200;
    const out = fontSheetPixels(PixelFormat.R8G8B8, rgb, 2, 1)!;
    expect(out[3]).toBe(0);
    expect(out[7]).toBe(200);
  });

  it('returns nothing for a format fonts do not use', () => {
    expect(fontSheetPixels(PixelFormat.Depth16, new Uint8Array(128), 8, 8)).toBeUndefined();
  });
});

describe('fontGlyphCoverage', () => {
  function font(inked: number[]) {
    const data = sheet(inked);
    return {
      texture: { format: PixelFormat.R8G8B8A8, mipmaps: [{ data, width: 8, height: 8 }] },
      chars: [0, 1, 2, 3].map(cellUV),
    } as any;
  }

  it('lists the codes with ink', () => {
    expect([...fontGlyphCoverage(font([0, 3]))].sort()).toEqual([0, 3]);
  });

  it('falls back to printable ASCII when the sheet cannot be read', () => {
    const set = fontGlyphCoverage({ texture: { format: PixelFormat.Depth16, mipmaps: [] }, chars: [] } as any);
    expect(set.has('A'.charCodeAt(0))).toBe(true);
    expect(set.has(233)).toBe(false);
  });
});
