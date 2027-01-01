/**
 * Sharp Text: once text is drawn larger than its font sheet, a sheet painted
 * from a font file takes the sheet's place (see realFontPainter.ts). At its
 * own size the original stays: its letters were made for those pixels.
 *
 * @file realFontSheets.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
import { GUI_IMAGES } from "@engine/gui/GUIDrawState";
import { paintFontSheet, type RealFontFace } from "@engine/gui/realFontPainter";
import { finerFontPicture } from "@engine/gui/screenTextScale";
import { loadFontSheet } from "@engine/render/gpu/GpuTextureCache";

export type RealFont = 'menu' | 'bold' | 'regular';

export const FACES: Record<RealFont, RealFontFace> = {
  menu: { family: 'KotOR Menu', weight: 475, smallCapitals: true, signs: { family: 'KotOR Text', weight: 400 } },
  bold: { family: 'KotOR Text', weight: 700, smallCapitals: false },
  regular: { family: 'KotOR Text', weight: 400, smallCapitals: false },
};

/** The font each of the games' sheets is drawn from. The console's pixel font stays as it is. */
const SHEETS: Record<string, RealFont> = {
  'dialogfont16x16': 'menu', 'dialogfont16x16a': 'menu', 'dialogfont16x16b': 'menu',
  'dialogfont10x10': 'menu', 'dialogfont10x10a': 'menu', 'dialogfont10x10b': 'menu',
  'dialogfont32x32': 'menu', 'dialogfont32x32b': 'menu',
  'fnt_d16x16': 'bold', 'fnt_d16x16b': 'bold', 'fnt_credits': 'bold', 'fnt_creditsb': 'bold',
  'fnt_d16x16a': 'regular', 'fnt_creditsa': 'regular',
};

/**
 * The sheets the games come with, by {@link sheetHash}. Translations and mods
 * put other alphabets in the same places, so any other sheet is left alone.
 */
const ORIGINAL_SHEETS = new Set([
  '78d742d0', '4604c2e4', 'edbd848e', 'e16eafd6', '0c980eb4', '2f7684f7', '69bd7393', 'b010d2b3',
  '14deed22', 'd3cf048d', '0f877910', '104b0616', '5e43b7fb', '7ca80199',
]);

/** Pixels painted for each of the sheet's; the text shader averages them down to the size drawn. */
const FACTOR = 4;
/** Screen pixels per sheet pixel from which the painted sheet is used. */
const MIN_SCALE = 1.02;

const urls = new Map<RealFont, string>();
const faces = new Map<RealFont, Promise<boolean>>();
/** Per sheet: the painted sheet's name once it can be drawn; null while it is painted, or if it can't be. */
const painted = new Map<string, string | null>();

/** The file of a font Sharp Text draws with. Without one, its sheets stay the originals. */
export function registerRealFont(font: RealFont, url: string): void {
  urls.set(font, url);
  faces.delete(font);
}

/** FNV-1a of a sheet's pixels as stored. */
export function sheetHash(data: Uint8Array): string {
  let hash = 0x811c9dc5;
  for(let i = 0; i < data.length; i++) hash = Math.imul(hash ^ data[i], 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function isOriginalSheet(hash: string): boolean {
  return ORIGINAL_SHEETS.has(hash);
}

/**
 * The painted sheet to draw `font` from at `scale` screen pixels to one of the
 * sheet's, or null for the original. `ready` loads a texture, so the text
 * never goes missing while the new sheet is on its way.
 */
export function realFontPicture(font: string, scale: number, ready: (texture: string) => Promise<void>): string | null {
  if(!(scale > MIN_SCALE)) return null;
  const kind = SHEETS[font];
  if(!kind || !urls.has(kind)) return null;
  const known = painted.get(font);
  if(known !== undefined) return known;
  painted.set(font, null);
  paint(font, kind, ready).then((name) => { painted.set(font, name); }, (error) => {
    console.warn(`Sharp Text: could not paint ${font}`, error);
  });
  return null;
}

async function paint(font: string, kind: RealFont, ready: (texture: string) => Promise<void>): Promise<string | null> {
  const face = FACES[kind];
  const [sheet, loaded, signs] = await Promise.all([loadFontSheet(font), loadFace(kind), face.signs ? loadFace('regular') : false]);
  if(!sheet || !loaded || !isOriginalSheet(sheetHash(sheet.stored))) return null;
  const finer = finerFontPicture(font, Infinity);
  const pictures = finer ? await loadFontSheet(finer) : null;
  const image = paintFontSheet(sheet, signs ? face : { ...face, signs: undefined }, FACTOR, pictures ?? undefined);
  if(!image) return null;
  const name = `__font_${font}`;
  GUI_IMAGES.set(name, { pixels: image.data, width: image.width, height: image.height, oneLevel: true });
  await ready(name);
  return name;
}

function loadFace(kind: RealFont): Promise<boolean> {
  let face = faces.get(kind);
  if(!face){
    if(!urls.has(kind)) return Promise.resolve(false);
    const { family, weight } = FACES[kind];
    const file = new FontFace(family, `url("${urls.get(kind)}")`, { weight: String(weight) });
    faces.set(kind, face = file.load().then(() => { document.fonts.add(file); return true; }, (error) => {
      console.warn(`Sharp Text: could not load the ${kind} font`, error);
      return false;
    }));
  }
  return face;
}

