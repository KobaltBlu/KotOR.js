/**
 * Layer blend modes for CPU flatten of the image document.
 *
 * @file imageBlend.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import type { ImageBlendMode, ImageDocument, ImageRect } from "@apps/forge/image/imageTypes";

function blendChannel(dst: number, src: number, mode: ImageBlendMode): number {
  switch (mode) {
    case "multiply":
      return (dst * src) / 255;
    case "screen":
      return 255 - ((255 - dst) * (255 - src)) / 255;
    case "overlay":
      return dst < 128 ? (2 * dst * src) / 255 : 255 - (2 * (255 - dst) * (255 - src)) / 255;
    case "add":
      return Math.min(255, dst + src);
    case "darken":
      return Math.min(dst, src);
    case "lighten":
      return Math.max(dst, src);
    default:
      return src;
  }
}

/** Blend `src` over `dst`, or only the bytes from `from` to `to`. */
export function compositeLayer(
  dst: Uint8ClampedArray,
  src: Uint8ClampedArray | Uint8Array,
  opacity: number,
  mode: ImageBlendMode,
  from = 0,
  to = dst.length,
): void {
  const op = Math.max(0, Math.min(1, opacity));
  const n = Math.min(to, dst.length, src.length);
  for (let i = from; i < n; i += 4) {
    const srcA = (src[i + 3] / 255) * op;
    if (srcA <= 0) {
      // The games use alpha for shine too, so a clear pixel's colour still shows.
      if (dst[i + 3] === 0 && !(dst[i] | dst[i + 1] | dst[i + 2])) {
        dst[i] = src[i];
        dst[i + 1] = src[i + 1];
        dst[i + 2] = src[i + 2];
      }
      continue;
    }
    const dstA = dst[i + 3] / 255;
    const outA = srcA + dstA * (1 - srcA);
    if (outA <= 0) {
      continue;
    }
    // There is nothing to blend with where what is below is clear.
    const below = dstA > 0 ? 1 : 0;
    const br = blendChannel(dst[i] * below, src[i], mode);
    const bg = blendChannel(dst[i + 1] * below, src[i + 1], mode);
    const bb = blendChannel(dst[i + 2] * below, src[i + 2], mode);
    dst[i] = (br * srcA + dst[i] * dstA * (1 - srcA)) / outA;
    dst[i + 1] = (bg * srcA + dst[i + 1] * dstA * (1 - srcA)) / outA;
    dst[i + 2] = (bb * srcA + dst[i + 2] * dstA * (1 - srcA)) / outA;
    dst[i + 3] = outA * 255;
  }
}

export function flattenDocument(doc: ImageDocument): Uint8ClampedArray {
  const out = new Uint8ClampedArray(doc.width * doc.height * 4);
  flattenInto(out, doc, { x: 0, y: 0, w: doc.width, h: doc.height });
  return out;
}

/** Flatten again only the part of `out` that `rect` covers. The rectangle must lie inside the document. */
export function flattenInto(out: Uint8ClampedArray, doc: ImageDocument, rect: ImageRect): void {
  const layers = doc.layers.filter((layer) => layer.visible && (layer.kind || "raster") === "raster");
  for (let y = rect.y; y < rect.y + rect.h; y++) {
    const from = (y * doc.width + rect.x) * 4;
    const to = from + rect.w * 4;
    out.fill(0, from, to);
    for (const layer of layers) {
      compositeLayer(out, layer.pixels, layer.opacity, layer.blend, from, to);
    }
  }
}
