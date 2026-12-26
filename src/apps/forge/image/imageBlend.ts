/**
 * Layer blend modes for CPU flatten of the image document.
 *
 * @file imageBlend.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import type { ImageBlendMode, ImageDocument, ImageLayer, ImageRect } from "@apps/forge/image/imageTypes";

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

/**
 * Blend `src` over `dst`, or only the bytes from `from` to `to`. A `mask` says
 * how much of each pixel of `src` shows. With `keepAlpha`, `src` only colours
 * what is in `dst` already.
 */
export function compositeLayer(
  dst: Uint8ClampedArray,
  src: Uint8ClampedArray | Uint8Array,
  opacity: number,
  mode: ImageBlendMode,
  from = 0,
  to = dst.length,
  mask?: Uint8Array,
  keepAlpha = false,
): void {
  const op = Math.max(0, Math.min(1, opacity));
  const n = Math.min(to, dst.length, src.length);
  for (let i = from; i < n; i += 4) {
    const shown = mask ? mask[i >> 2] : 255;
    if (!shown) continue;
    const srcA = (src[i + 3] / 255) * op * (shown / 255);
    if (keepAlpha) {
      if (srcA <= 0 || dst[i + 3] === 0) continue;
      for (let c = i; c < i + 3; c++) {
        dst[c] += (blendChannel(dst[c], src[c], mode) - dst[c]) * srcA;
      }
      continue;
    }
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
    // Modes only count as far as there is something below: over a clear pixel, a colour is itself.
    for (let c = i; c < i + 3; c++) {
      const color = src[c] + (blendChannel(dst[c], src[c], mode) - src[c]) * dstA;
      dst[c] = (color * srcA + dst[c] * dstA * (1 - srcA)) / outA;
    }
    dst[i + 3] = outA * 255;
  }
}

export function flattenDocument(doc: ImageDocument): Uint8ClampedArray {
  const out = new Uint8ClampedArray(doc.width * doc.height * 4);
  flattenInto(out, doc, { x: 0, y: 0, w: doc.width, h: doc.height });
  return out;
}

/** A layer with the layers in it (a group's) and those clipped to it. */
interface LayerNode {
  layer: ImageLayer;
  children: LayerNode[];
  clipped: LayerNode[];
}

const isGroup = (layer: ImageLayer): boolean => layer.kind === "group";

function layerTree(layers: readonly ImageLayer[]): LayerNode[] {
  let i = 0;
  const take = (depth: number): LayerNode[] => {
    const nodes: LayerNode[] = [];
    let base: LayerNode | undefined;
    while (i < layers.length && (layers[i].groupDepth || 0) >= depth) {
      const layer = layers[i++];
      const node: LayerNode = {
        layer,
        children: isGroup(layer) ? take((layer.groupDepth || 0) + 1) : [],
        clipped: [],
      };
      // A layer Forge has no picture of can't be clipped to.
      if (layer.clipping && base && (isGroup(base.layer) || base.layer.pixels.length)) {
        base.clipped.push(node);
        continue;
      }
      if (!layer.clipping) base = node;
      nodes.push(node);
    }
    return nodes;
  };
  return take(0);
}

/** Draws one row of the document at a time. */
class RowPainter {
  private readonly spare: Uint8ClampedArray[] = [];
  private used = 0;
  private from = 0;

  constructor(private readonly tree: LayerNode[], private readonly pixels: number) {}

  /** Draw into `row` the pixels of the document from the pixel numbered `from`. */
  paint(row: Uint8ClampedArray, from: number): void {
    this.from = from;
    this.used = 0;
    this.drawAll(row, this.tree);
  }

  private take(copyOf?: Uint8ClampedArray): Uint8ClampedArray {
    const row = this.spare[this.used] ??= new Uint8ClampedArray(this.pixels * 4);
    this.used += 1;
    if (copyOf) row.set(copyOf);
    else row.fill(0);
    return row;
  }

  private mask(layer: ImageLayer): Uint8Array | undefined {
    return layer.mask?.pixels.subarray(this.from, this.from + this.pixels);
  }

  private drawAll(row: Uint8ClampedArray, nodes: LayerNode[]): void {
    for (const node of nodes) {
      const { layer } = node;
      if (!layer.visible) continue;
      const used = this.used;
      if (isGroup(layer) && layer.foreignBlend === "pass through" && !node.clipped.length) {
        this.drawThrough(row, node);
      } else {
        const picture = this.picture(node);
        if (picture) compositeLayer(row, picture, layer.opacity, layer.blend, 0, row.length, this.mask(layer));
      }
      this.used = used;
    }
  }

  /** A group whose layers blend with what is below the group. */
  private drawThrough(row: Uint8ClampedArray, node: LayerNode): void {
    const { opacity } = node.layer;
    const mask = this.mask(node.layer);
    if (opacity >= 1 && !mask) {
      this.drawAll(row, node.children);
      return;
    }
    const full = this.take(row);
    this.drawAll(full, node.children);
    for (let i = 0; i < row.length; i += 4) {
      const part = Math.max(0, Math.min(1, opacity)) * (mask ? mask[i >> 2] / 255 : 1);
      if (part <= 0) continue;
      const before = row[i + 3] * (1 - part);
      const after = full[i + 3] * part;
      const alpha = before + after;
      for (let c = i; c < i + 3; c++) {
        row[c] = alpha > 0 ? (row[c] * before + full[c] * after) / alpha : full[c];
      }
      row[i + 3] = alpha;
    }
  }

  /** What a layer or group shows by itself, with what is clipped to it, before its own opacity and mask. */
  private picture(node: LayerNode): Uint8ClampedArray | undefined {
    const { layer, children, clipped } = node;
    let row: Uint8ClampedArray;
    if (isGroup(layer)) {
      row = this.take();
      this.drawAll(row, children);
    } else {
      if (!layer.pixels.length) return undefined;
      const own = layer.pixels.subarray(this.from * 4, (this.from + this.pixels) * 4);
      if (!clipped.length) return own;
      row = this.take(own);
    }
    for (const over of clipped) {
      if (!over.layer.visible) continue;
      const used = this.used;
      const picture = this.picture(over);
      if (picture) {
        compositeLayer(row, picture, over.layer.opacity, over.layer.blend, 0, row.length, this.mask(over.layer), true);
      }
      this.used = used;
    }
    return row;
  }
}

/** Flatten again only the part of `out` that `rect` covers. The rectangle must lie inside the document. */
export function flattenInto(out: Uint8ClampedArray, doc: ImageDocument, rect: ImageRect): void {
  const painter = new RowPainter(layerTree(doc.layers), rect.w);
  for (let y = rect.y; y < rect.y + rect.h; y++) {
    const from = y * doc.width + rect.x;
    const row = out.subarray(from * 4, (from + rect.w) * 4);
    row.fill(0);
    painter.paint(row, from);
  }
}
