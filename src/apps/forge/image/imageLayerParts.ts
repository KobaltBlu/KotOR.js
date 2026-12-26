/**
 * What a layer has besides its pixels on the canvas: a mask, and the part of
 * its picture that lies outside the canvas.
 *
 * Both are replaced and never changed in place, so copies of a layer (undo
 * steps among them) can share them.
 *
 * @file imageLayerParts.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import type { ImageLayer, ImageMask, ImageOverflow } from "@apps/forge/image/imageTypes";

/** Copy the part of `src` that falls inside `dst`, with `src`'s corner at (dx, dy). `size` values per pixel. */
function paste(
  src: Uint8Array | Uint8ClampedArray, srcW: number, srcH: number,
  dst: Uint8Array | Uint8ClampedArray, dstW: number, dstH: number,
  dx: number, dy: number, size: number,
): void {
  const x0 = Math.max(0, -dx);
  const x1 = Math.min(srcW, dstW - dx);
  if (x1 <= x0) return;
  for (let y = Math.max(0, -dy); y < Math.min(srcH, dstH - dy); y++) {
    const from = y * srcW;
    dst.set(src.subarray((from + x0) * size, (from + x1) * size), ((y + dy) * dstW + x0 + dx) * size);
  }
}

/** The mask as it is on a canvas of another size, moved by (dx, dy). */
export function moveMask(mask: ImageMask, w: number, h: number, dx: number, dy: number, toW: number, toH: number): ImageMask {
  const pixels = new Uint8Array(toW * toH).fill(mask.outside);
  paste(mask.pixels, w, h, pixels, toW, toH, dx, dy, 1);
  return { pixels, outside: mask.outside };
}

/** The layer's whole picture: what is on the canvas, and round it what isn't. */
export function wholePicture(layer: ImageLayer, w: number, h: number): ImageOverflow {
  const over = layer.overflow;
  if (!over) return { x: 0, y: 0, width: w, height: h, pixels: layer.pixels };
  const x = Math.min(0, over.x);
  const y = Math.min(0, over.y);
  const width = Math.max(w, over.x + over.width) - x;
  const height = Math.max(h, over.y + over.height) - y;
  const pixels = new Uint8ClampedArray(width * height * 4);
  paste(over.pixels, over.width, over.height, pixels, width, height, over.x - x, over.y - y, 4);
  paste(layer.pixels, w, h, pixels, width, height, -x, -y, 4);
  return { x, y, width, height, pixels };
}

/** Give the layer this picture on a canvas of `w` by `h`, and keep what sticks out. */
export function placePicture(layer: ImageLayer, picture: ImageOverflow, w: number, h: number): void {
  const pixels = new Uint8ClampedArray(w * h * 4);
  paste(picture.pixels, picture.width, picture.height, pixels, w, h, picture.x, picture.y, 4);
  layer.pixels = pixels;
  const sticksOut = picture.x < 0 || picture.y < 0 || picture.x + picture.width > w || picture.y + picture.height > h;
  layer.overflow = sticksOut ? picture : undefined;
}
