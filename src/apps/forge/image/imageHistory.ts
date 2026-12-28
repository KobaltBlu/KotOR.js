/**
 * Undo snapshots of the image document, cut into tiles. Tiles that didn't
 * change are shared with the snapshot before, so a brush stroke costs the
 * tiles it touched and not a copy of every layer.
 *
 * @file imageHistory.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { cloneDocument } from "@apps/forge/image/imageDocument";
import type { ImageDocument, ImageLayer } from "@apps/forge/image/imageTypes";

const TILE = 128;

export interface ImageSnapshot {
  /** The document with its layers' pixels and its selection left out. */
  document: ImageDocument;
  /** Per layer: tiles in rows, or the whole buffer when it isn't one pixel per position. */
  tiles: Uint32Array[][];
  selection: Uint8Array | null;
}

const isPainted = (layer: ImageLayer, doc: ImageDocument): boolean => layer.pixels.length === doc.width * doc.height * 4;

/** The pixels as whole 32-bit values, four times fewer to compare and copy. */
function words(pixels: Uint8ClampedArray): Uint32Array {
  const aligned = pixels.byteOffset % 4 === 0 ? pixels : new Uint8ClampedArray(pixels);
  return new Uint32Array(aligned.buffer, aligned.byteOffset, aligned.length >> 2);
}

function sameWords(a: ArrayLike<number> | undefined, b: ArrayLike<number>): boolean {
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function eachTile(width: number, height: number, visit: (x: number, y: number, w: number, h: number) => void): void {
  for (let y = 0; y < height; y += TILE) {
    for (let x = 0; x < width; x += TILE) {
      visit(x, y, Math.min(TILE, width - x), Math.min(TILE, height - y));
    }
  }
}

function sameTile(tile: Uint32Array | undefined, all: Uint32Array, width: number, x: number, y: number, w: number, h: number): boolean {
  if (!tile || tile.length !== w * h) return false;
  let at = 0;
  for (let row = y; row < y + h; row++) {
    for (let from = row * width + x, end = from + w; from < end; from++, at++) {
      if (tile[at] !== all[from]) return false;
    }
  }
  return true;
}

function cutTiles(layer: ImageLayer, doc: ImageDocument, before?: Uint32Array[]): Uint32Array[] {
  const all = words(layer.pixels);
  if (!isPainted(layer, doc)) {
    return [sameWords(before?.[0], all) ? before![0] : all.slice()];
  }
  const tiles: Uint32Array[] = [];
  eachTile(doc.width, doc.height, (x, y, w, h) => {
    const old = before?.[tiles.length];
    if (sameTile(old, all, doc.width, x, y, w, h)) {
      tiles.push(old!);
      return;
    }
    const tile = new Uint32Array(w * h);
    for (let row = 0; row < h; row++) {
      const from = (y + row) * doc.width + x;
      tile.set(all.subarray(from, from + w), row * w);
    }
    tiles.push(tile);
  });
  return tiles;
}

/** A copy of the document, sharing what it can with `before`. */
export function snapshotDocument(doc: ImageDocument, before?: ImageSnapshot): ImageSnapshot {
  const sameSize = before?.document.width === doc.width && before.document.height === doc.height;
  const oldTiles = new Map(sameSize ? before.document.layers.map((layer, i) => [layer.id, before.tiles[i]]) : []);
  const bare = cloneDocument({
    ...doc,
    selection: null,
    layers: doc.layers.map((layer) => ({ ...layer, pixels: new Uint8ClampedArray(0) })),
  });
  const selection = doc.selection && before?.selection && sameWords(before.selection, doc.selection)
    ? before.selection
    : doc.selection && new Uint8Array(doc.selection);
  return {
    document: bare,
    tiles: doc.layers.map((layer) => cutTiles(layer, doc, oldTiles.get(layer.id))),
    selection,
  };
}

export function restoreDocument(snapshot: ImageSnapshot): ImageDocument {
  const doc = cloneDocument(snapshot.document);
  doc.selection = snapshot.selection && new Uint8Array(snapshot.selection);
  doc.layers.forEach((layer, i) => {
    const tiles = snapshot.tiles[i];
    const size = tiles.reduce((sum, tile) => sum + tile.length, 0);
    const all = new Uint32Array(size);
    if (size !== doc.width * doc.height) {
      all.set(tiles[0] ?? []);
    } else {
      let at = 0;
      eachTile(doc.width, doc.height, (x, y, w, h) => {
        const tile = tiles[at++];
        for (let row = 0; row < h; row++) {
          all.set(tile.subarray(row * w, (row + 1) * w), (y + row) * doc.width + x);
        }
      });
    }
    layer.pixels = new Uint8ClampedArray(all.buffer);
  });
  return doc;
}

/** Whether both would save the same: the selection and the colours in hand don't count. */
export function savesTheSame(a: ImageSnapshot, b: ImageSnapshot): boolean {
  const saved = ({ document: doc }: ImageSnapshot) => JSON.stringify([
    doc.width, doc.height, doc.txiText, doc.encode, !!doc.psd,
    doc.layers.map((layer) => ({ ...layer, pixels: null as null })),
  ]);
  return saved(a) === saved(b)
    && a.tiles.every((tiles, i) => tiles.length === b.tiles[i].length && tiles.every((tile, t) => tile === b.tiles[i][t] || sameWords(tile, b.tiles[i][t])));
}

/** How many of the oldest snapshots to forget to keep the rest within `limit` bytes. The newest always stays. */
export function snapshotsOverLimit(snapshots: readonly ImageSnapshot[], limit: number): number {
  const counted = new Set<object>();
  let bytes = 0;
  for (let i = snapshots.length - 1; i >= 0; i--) {
    const { selection, tiles } = snapshots[i];
    for (const part of selection ? [selection, ...tiles.flat()] : tiles.flat()) {
      if (counted.has(part)) continue;
      counted.add(part);
      bytes += part.byteLength;
    }
    if (bytes > limit && i < snapshots.length - 1) return i + 1;
  }
  return 0;
}
