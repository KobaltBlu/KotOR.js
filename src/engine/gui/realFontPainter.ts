/**
 * Paints a sharper copy of one of the games' font sheets: the same cells,
 * more pixels, letters drawn from a font file. Text is laid out from the
 * sheet's TXI alone, so drawing from the copy moves nothing.
 *
 * @file realFontPainter.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
import { WINDOWS1252_REPLACEMENT, windows1252Byte, windows1252Char } from "@core/binary/windows1252";

export interface FontCoord { x: number; y: number }

/** A font sheet: RGBA rows bottom-up, as the games store them, and where its letters sit. */
export interface FontSheet {
  width: number;
  height: number;
  rgba: Uint8Array;
  upperLeft: readonly FontCoord[];
  lowerRight: readonly FontCoord[];
}

/** A rectangle in sheet pixels, from the top left. */
export interface FontCell { x: number; y: number; w: number; h: number }

/** A letter's ink within its cell, in parts of a pixel. */
export interface FontInk { left: number; right: number; top: number; bottom: number }

/** How a letter reaches from its origin at one size: left and right of it, above and below the baseline. */
export interface GlyphReach { left: number; right: number; ascent: number; descent: number }

export interface GlyphPlacement {
  /** Where the letter's origin goes, in painted pixels from the cell's corner. */
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
}

export interface RealFontFace {
  family: string;
  weight: number;
  /** Lower case is drawn as small capitals. */
  smallCapitals: boolean;
}

/** The most a letter is widened to fill the original's ink. */
const MAX_STRETCH = 1.12;
/** Alpha (0 to 1) that counts as ink. */
const INK = 0.15;
const FIRST_LETTER = 0x21;
const LAST_LETTER = 0xFF;
/** Codes the code page has no letter for, and the blank ones. */
const NOT_LETTERS = new Set([0x7F, 0x81, 0x8D, 0x8F, 0x90, 0x9D, 0xA0, 0xAD]);

export function fontCell(sheet: FontSheet, code: number): FontCell | null {
  const ul = sheet.upperLeft[code], lr = sheet.lowerRight[code];
  if(!ul || !lr) return null;
  const x = Math.round(ul.x * sheet.width), y = Math.round((1 - ul.y) * sheet.height);
  const w = Math.round(lr.x * sheet.width) - x, h = Math.round((1 - lr.y) * sheet.height) - y;
  if(!(w > 0) || !(h > 0) || x < 0 || y < 0 || x + w > sheet.width || y + h > sheet.height) return null;
  return { x, y, w, h };
}

/** The first and last edge of the ink along a line of peak alphas; a part-covered pixel counts in part. */
function inkEdges(peaks: number[]): [number, number] | null {
  const first = peaks.findIndex((v) => v > INK);
  if(first < 0) return null;
  let last = peaks.length - 1;
  while(peaks[last] <= INK) last--;
  if(first === last) return [first, first + 1];
  return [first + 1 - peaks[first], last + peaks[last]];
}

/** Where the letter's ink lies. A lone inked row at the cell's edge belongs to the letter in the next row of the sheet. */
export function measureInk(sheet: FontSheet, cell: FontCell): FontInk | null {
  const alpha = (x: number, y: number) => sheet.rgba[((sheet.height - 1 - cell.y - y) * sheet.width + cell.x + x) * 4 + 3] / 255;
  const rows = Array.from({ length: cell.h }, (_, y) => {
    let peak = 0;
    for(let x = 0; x < cell.w; x++) peak = Math.max(peak, alpha(x, y));
    return peak;
  });
  const last = cell.h - 1;
  if(rows.some((v, y) => y > 1 && v > INK) && rows[0] > INK && rows[1] <= INK) rows[0] = 0;
  if(rows.some((v, y) => y < last - 1 && v > INK) && rows[last] > INK && rows[last - 1] <= INK) rows[last] = 0;
  const vertical = inkEdges(rows);
  if(!vertical) return null;
  const columns = Array.from({ length: cell.w }, (_, x) => {
    let peak = 0;
    for(let y = 0; y < cell.h; y++) if(rows[y] > INK) peak = Math.max(peak, alpha(x, y));
    return peak;
  });
  const horizontal = inkEdges(columns);
  if(!horizontal) return null;
  return { left: horizontal[0], right: horizontal[1], top: vertical[0], bottom: vertical[1] };
}

/** The character to draw for a code, and whether as a small capital; null where the original's picture stays. */
export function letterFor(code: number, smallCapitals: boolean): { char: string; small: boolean } | null {
  if(code < FIRST_LETTER || code > LAST_LETTER || NOT_LETTERS.has(code)) return null;
  const char = windows1252Char(code);
  if(!smallCapitals) return { char, small: false };
  const upper = char.toUpperCase();
  // ß has no single capital, and the capitals of µ and ƒ are not in the code page.
  const known = upper !== char && upper.length === 1 && windows1252Byte(upper.charCodeAt(0)) !== WINDOWS1252_REPLACEMENT;
  return known ? { char: upper, small: true } : { char, small: char === 'ß' };
}

/** Fit a letter over the original's ink, on the original's baseline, inside its cell. */
export function placeGlyph(cell: FontCell, ink: FontInk, baseline: number, reach: GlyphReach, factor: number): GlyphPlacement {
  const width = reach.left + reach.right;
  const target = (ink.right - ink.left) * factor;
  const scaleX = width > 0 ? Math.min(MAX_STRETCH, target / width) : 1;
  const above = baseline * factor, below = (cell.h - baseline) * factor;
  const scaleY = Math.min(1, reach.ascent > 0 ? above / reach.ascent : 1, reach.descent > 0 ? below / reach.descent : 1);
  const left = ink.left * factor + (target - width * scaleX) / 2;
  return { x: left + reach.left * scaleX, y: baseline * factor, scaleX, scaleY };
}

/** Whether a code draws nothing. Some sheets have specks in the space's cell. */
export function isBlank(code: number): boolean {
  return code === 0x20 || code === 0xA0;
}

type Ctx = OffscreenCanvasRenderingContext2D;

function reachOf(ctx: Ctx, char: string): GlyphReach {
  const m = ctx.measureText(char);
  return { left: m.actualBoundingBoxLeft, right: m.actualBoundingBoxRight, ascent: m.actualBoundingBoxAscent, descent: m.actualBoundingBoxDescent };
}

const MEASURE_SIZE = 1000;

/** The font size at which `char` stands `height` tall. */
function sizeFor(ctx: Ctx, face: RealFontFace, char: string, height: number): number {
  ctx.font = fontAt(face, MEASURE_SIZE);
  return (height / reachOf(ctx, char).ascent) * MEASURE_SIZE;
}

const fontAt = (face: RealFontFace, size: number) => `${face.weight} ${size}px "${face.family}"`;

/** The colour the sheet's letters are painted in (K1's large headings are blue). */
function inkColour(sheet: FontSheet, cell: FontCell): string {
  let best = -1, at = 0;
  for(let y = 0; y < cell.h; y++) for(let x = 0; x < cell.w; x++){
    const i = ((sheet.height - 1 - cell.y - y) * sheet.width + cell.x + x) * 4;
    if(sheet.rgba[i + 3] > best){ best = sheet.rgba[i + 3]; at = i; }
  }
  return `rgb(${sheet.rgba[at]}, ${sheet.rgba[at + 1]}, ${sheet.rgba[at + 2]})`;
}

function sheetCanvas(sheet: FontSheet): OffscreenCanvas {
  const canvas = new OffscreenCanvas(sheet.width, sheet.height);
  const image = new ImageData(sheet.width, sheet.height);
  const row = sheet.width * 4;
  for(let y = 0; y < sheet.height; y++) image.data.set(sheet.rgba.subarray((sheet.height - 1 - y) * row, (sheet.height - y) * row), y * row);
  canvas.getContext('2d')!.putImageData(image, 0, 0);
  return canvas;
}

/**
 * Paint `sheet` at `factor` times its size with the letters of `face`. The pad
 * buttons and unused codes are enlarged from `pictures` (a finer copy of the
 * sheet with the same layout) or the sheet itself. Null when the sheet has no
 * letters to measure.
 */
export function paintFontSheet(sheet: FontSheet, face: RealFontFace, factor: number, pictures: FontSheet = sheet): ImageData | null {
  const cellOf = (char: string) => fontCell(sheet, char.charCodeAt(0));
  const capital = cellOf('H'), lower = cellOf(face.smallCapitals ? 'h' : 'x');
  const capitalInk = capital && measureInk(sheet, capital), lowerInk = lower && measureInk(sheet, lower);
  if(!capital || !capitalInk || !lowerInk) return null;

  const canvas = new OffscreenCanvas(sheet.width * factor, sheet.height * factor);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if(!ctx) return null;
  const baseline = capitalInk.bottom;
  const smallSize = sizeFor(ctx, face, face.smallCapitals ? 'H' : 'x', (lowerInk.bottom - lowerInk.top) * factor);
  // Upper and lower case of one font share a size; the lower case, being most of any text, sets it.
  const size = face.smallCapitals ? sizeFor(ctx, face, 'H', (capitalInk.bottom - capitalInk.top) * factor) : smallSize;
  const colour = inkColour(sheet, capital);
  const source = sheetCanvas(pictures), finer = pictures.width / sheet.width;
  ctx.imageSmoothingQuality = 'high';

  const count = Math.min(sheet.upperLeft.length, sheet.lowerRight.length);
  for(let code = 0; code < count; code++){
    const cell = fontCell(sheet, code);
    if(!cell || isBlank(code)) continue;
    const letter = letterFor(code, face.smallCapitals);
    const ink = letter && measureInk(sheet, cell);
    ctx.save();
    ctx.beginPath();
    ctx.rect(cell.x * factor, cell.y * factor, cell.w * factor, cell.h * factor);
    ctx.clip();
    if(letter && ink){
      ctx.font = fontAt(face, letter.small ? smallSize : size);
      const at = placeGlyph(cell, ink, baseline, reachOf(ctx, letter.char), factor);
      ctx.translate(cell.x * factor + at.x, cell.y * factor + at.y);
      ctx.scale(at.scaleX, at.scaleY);
      ctx.fillStyle = colour;
      ctx.fillText(letter.char, 0, 0);
    }else{
      ctx.drawImage(source, cell.x * finer, cell.y * finer, cell.w * finer, cell.h * finer, cell.x * factor, cell.y * factor, cell.w * factor, cell.h * factor);
    }
    ctx.restore();
  }
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}
