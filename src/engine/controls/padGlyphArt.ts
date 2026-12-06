import { glyphSvg, type PadButton, type PadFamily } from "@engine/controls/gamepad-glyphs";
import { GUI_IMAGES } from "@engine/gui/GuiDrawState";

/**
 * Pad button symbols as GUI textures. Each symbol is painted once into an
 * offscreen 2D canvas and stored in {@link GUI_IMAGES}, so the GUI pass in
 * the game canvas draws it like any other texture.
 *
 * @file padGlyphArt.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** Pixel size the symbols are painted at (they are drawn smaller). */
export const PAD_GLYPH_ART_SIZE = 64;

/** Texture name of a symbol. */
export function padGlyphTextureName(button: PadButton, family: PadFamily): string {
  return `padglyph_${family}_${button}`;
}

const pending = new Set<string>();
const listeners = new Set<() => void>();

/** Run `listener` whenever another symbol finishes painting. Returns an unsubscribe. */
export function onPadGlyphPainted(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The texture name of `button`'s symbol once it is painted, starting the
 * paint the first time it is asked for. Undefined while it is painting, and
 * where there is no 2D canvas (tests, workers).
 */
export function padGlyphTexture(button: PadButton, family: PadFamily): string | undefined {
  const name = padGlyphTextureName(button, family);
  if(GUI_IMAGES.has(name)) return name;
  if(!pending.has(name)) paint(name, button, family);
  return undefined;
}

function paint(name: string, button: PadButton, family: PadFamily){
  if(typeof document === 'undefined' || typeof Image === 'undefined') return;
  const size = PAD_GLYPH_ART_SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if(!ctx) return;
  pending.add(name);
  const image = new Image(size, size);
  image.onload = () => {
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(image, 0, 0, size, size);
    GUI_IMAGES.set(name, { pixels: ctx.getImageData(0, 0, size, size).data, width: size, height: size });
    pending.delete(name);
    for(const listener of [...listeners]) listener();
  };
  image.onerror = () => pending.delete(name);
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(glyphSvg(button, family, size));
}
