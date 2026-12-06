/**
 * Which characters a GUI font can actually draw. The game's fonts give
 * every one of their 256 cells a size, drawn or not, so a cell counts only
 * when its pixels have some ink.
 *
 * @file fontGlyphCoverage.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { PixelFormat } from "@core/enums/graphics/tpc/PixelFormat";
import { decodeBC } from "@gpu/textures/bcDecode";
import type { GUIFont } from "@engine/gui/GUIFont";

/** Alpha above this counts as ink. */
const INK_ALPHA = 32;

/** Glyph cell rectangle in a font's UV space (v = 1 at the top of the sheet). */
export interface GlyphUV { ul: { x: number; y: number }; lr: { x: number; y: number }; }

/**
 * RGBA pixels of the font sheet's top mip, rows in the order the data is
 * stored, or undefined when the format is not one fonts use.
 */
export function fontSheetPixels(format: number, data: Uint8Array, width: number, height: number): Uint8Array | undefined {
  const n = width * height;
  switch(format){
    case 0:
    case PixelFormat.R8G8B8A8:
    case PixelFormat.B8G8R8A8:
      return data.length >= n * 4 ? data : undefined;
    case PixelFormat.R8G8B8:
    case PixelFormat.B8G8R8: {
      // No alpha: take ink from brightness.
      if(data.length < n * 3) return undefined;
      const out = new Uint8Array(n * 4);
      for(let i = 0; i < n; i++){
        const v = Math.max(data[i * 3], data[i * 3 + 1], data[i * 3 + 2]);
        out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = v;
        out[i * 4 + 3] = v;
      }
      return out;
    }
    case PixelFormat.DXT1: {
      const rgba = decodeBC('bc1', data, width, height);
      for(let i = 0; i < n; i++){
        rgba[i * 4 + 3] = Math.max(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
      }
      return rgba;
    }
    case PixelFormat.DXT3:
      return decodeBC('bc2', data, width, height);
    case PixelFormat.DXT5:
      return decodeBC('bc3', data, width, height);
  }
  return undefined;
}

/** True when the cell `uv` has any ink in `rgba` (rows stored bottom-up, as the sheets are). */
export function glyphHasInk(rgba: Uint8Array, width: number, height: number, uv: GlyphUV): boolean {
  const x0 = Math.max(0, Math.floor(uv.ul.x * width));
  const x1 = Math.min(width, Math.ceil(uv.lr.x * width));
  const y0 = Math.max(0, Math.floor(uv.lr.y * height));
  const y1 = Math.min(height, Math.ceil(uv.ul.y * height));
  for(let y = y0; y < y1; y++){
    let i = (y * width + x0) * 4 + 3;
    for(let x = x0; x < x1; x++, i += 4){
      if(rgba[i] > INK_ALPHA) return true;
    }
  }
  return false;
}

const cache = new WeakMap<object, Set<number>>();

/**
 * Character codes `font` draws with ink. Falls back to printable ASCII when
 * the sheet's pixels can't be read.
 */
export function fontGlyphCoverage(font: GUIFont | undefined): Set<number> {
  const asciiOnly = () => {
    const s = new Set<number>();
    for(let c = 33; c <= 126; c++) s.add(c);
    return s;
  };
  const texture = font?.texture as unknown as { format?: number; mipmaps?: { data?: Uint8Array; width: number; height: number }[]; image?: { data?: Uint8Array; width: number; height: number } } | undefined;
  if(!font || !texture) return asciiOnly();
  const cached = cache.get(texture);
  if(cached) return cached;

  const level = texture.mipmaps?.[0] ?? texture.image;
  const rgba = level?.data ? fontSheetPixels(texture.format ?? 0, level.data, level.width, level.height) : undefined;
  if(!rgba || !level){
    return asciiOnly();
  }
  const out = new Set<number>();
  for(let code = 0; code < font.chars.length; code++){
    const ch = font.chars[code];
    if(ch && glyphHasInk(rgba, level.width, level.height, ch)) out.add(code);
  }
  cache.set(texture, out);
  return out;
}
