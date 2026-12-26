/**
 * Reads and writes PNG pixels exactly. A browser canvas can't: it forgets the
 * colour of a fully transparent pixel and rounds that of a faint one, and a
 * texture keeps its shine in the alpha.
 *
 * @file pngIo.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { unzlibSync, zlibSync } from "fflate";

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const DAMAGED = "It is damaged, or not a PNG this editor can read.";
/** Channels, and the bit depths allowed, by colour type. */
const COLOR_TYPES: Record<number, { channels: number; depths: number[] }> = {
  0: { channels: 1, depths: [1, 2, 4, 8, 16] },
  2: { channels: 3, depths: [8, 16] },
  3: { channels: 1, depths: [1, 2, 4, 8] },
  4: { channels: 2, depths: [8, 16] },
  6: { channels: 4, depths: [8, 16] },
};
const PALETTE = 3;
/** First column and row, then the steps between them, of each pass of an interlaced PNG. */
const INTERLACED = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];
const WHOLE = [[0, 0, 1, 1]];

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function paeth(left: number, up: number, upLeft: number): number {
  const p = left + up - upLeft;
  const a = Math.abs(p - left);
  const b = Math.abs(p - up);
  const c = Math.abs(p - upLeft);
  return a <= b && a <= c ? left : b <= c ? up : upLeft;
}

/** Undo the filter of the row at `at`, given where the row above starts (-1 for none). */
function unfilterRow(data: Uint8Array, at: number, above: number, length: number, step: number, filter: number): void {
  if (filter > 4) throw new Error(DAMAGED);
  if (!filter) return;
  for (let i = 0; i < length; i++) {
    const left = i >= step ? data[at + i - step] : 0;
    const up = above >= 0 ? data[above + i] : 0;
    const upLeft = i >= step && above >= 0 ? data[above + i - step] : 0;
    data[at + i] += filter === 1 ? left
      : filter === 2 ? up
      : filter === 3 ? (left + up) >> 1
      : paeth(left, up, upLeft);
  }
}

export function isPng(file: Uint8Array): boolean {
  return SIGNATURE.every((byte, i) => file[i] === byte);
}

interface PngChunks {
  header: DataView;
  palette?: Uint8Array;
  transparency?: Uint8Array;
  data: Uint8Array;
}

function readChunks(file: Uint8Array): PngChunks {
  if (!isPng(file)) throw new Error(DAMAGED);
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const parts: Uint8Array[] = [];
  let header: DataView | undefined;
  let palette: Uint8Array | undefined;
  let transparency: Uint8Array | undefined;
  for (let at = 8; at + 12 <= file.length;) {
    const length = view.getUint32(at);
    const end = at + 8 + length;
    if (end + 4 > file.length) break;
    const type = String.fromCharCode(...file.subarray(at + 4, at + 8));
    if (type === "IEND") break;
    const body = file.subarray(at + 8, end);
    if (["IHDR", "PLTE", "tRNS", "IDAT"].includes(type)) {
      if (crc32(file.subarray(at + 4, end)) !== view.getUint32(end)) throw new Error(DAMAGED);
      if (type === "IHDR" && length === 13) header = new DataView(body.buffer, body.byteOffset, length);
      else if (type === "PLTE") palette = body;
      else if (type === "tRNS") transparency = body;
      else if (type === "IDAT") parts.push(body);
    }
    at = end + 4;
  }
  if (!header || !parts.length) throw new Error(DAMAGED);
  const data = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    data.set(part, offset);
    offset += part.length;
  }
  return { header, palette, transparency, data };
}

/** Any PNG, as 8-bit RGBA. The colour values are the ones in the file: a colour profile is not applied. */
export function readPng(file: Uint8Array): { width: number; height: number; pixels: Uint8Array } {
  const { header, palette, transparency, data } = readChunks(file);
  const width = header.getUint32(0);
  const height = header.getUint32(4);
  const depth = header.getUint8(8);
  const colorType = header.getUint8(9);
  const interlace = header.getUint8(12);
  const kind = COLOR_TYPES[colorType];
  if (!width || !height || !kind?.depths.includes(depth) || interlace > 1 || (colorType === PALETTE && !palette)) {
    throw new Error(DAMAGED);
  }

  const { channels } = kind;
  const bits = channels * depth;
  const step = Math.max(1, bits >> 3);
  const passes = (interlace ? INTERLACED : WHOLE).map(([x, y, dx, dy]) => {
    const columns = Math.ceil((width - x) / dx);
    return { x, y, dx, dy, columns, rows: Math.ceil((height - y) / dy), rowBytes: Math.ceil(columns * bits / 8) };
  }).filter((pass) => pass.columns > 0 && pass.rows > 0);

  const expected = passes.reduce((total, pass) => total + pass.rows * (pass.rowBytes + 1), 0);
  let raw: Uint8Array;
  try {
    raw = unzlibSync(data, { out: new Uint8Array(expected) });
  } catch {
    throw new Error(DAMAGED);
  }
  if (raw.length < expected) throw new Error(DAMAGED);

  const pixels = new Uint8Array(width * height * 4);
  const highest = 2 ** depth - 1;
  const gray = colorType === 0 || colorType === 4;
  // Without an alpha channel, one colour can stand for "clear".
  const clear = transparency && (colorType === 0 || colorType === 2) && transparency.length >= channels * 2
    ? Array.from({ length: channels }, (_, c) => (transparency[c * 2] << 8) | transparency[c * 2 + 1])
    : undefined;
  const sample = new Array<number>(channels).fill(0);
  let at = 0;
  for (const pass of passes) {
    let above = -1;
    for (let row = 0; row < pass.rows; row++) {
      const filter = raw[at++];
      unfilterRow(raw, at, above, pass.rowBytes, step, filter);
      for (let column = 0; column < pass.columns; column++) {
        for (let c = 0; c < channels; c++) {
          const i = column * channels + c;
          sample[c] = depth === 8 ? raw[at + i]
            : depth === 16 ? (raw[at + i * 2] << 8) | raw[at + i * 2 + 1]
            : (raw[at + (i * depth >> 3)] >> (8 - depth - (i * depth & 7))) & highest;
        }
        const out = ((pass.y + row * pass.dy) * width + pass.x + column * pass.dx) * 4;
        if (colorType === PALETTE) {
          const entry = sample[0];
          if (entry * 3 + 2 >= palette!.length) throw new Error(DAMAGED);
          pixels[out] = palette![entry * 3];
          pixels[out + 1] = palette![entry * 3 + 1];
          pixels[out + 2] = palette![entry * 3 + 2];
          pixels[out + 3] = transparency?.[entry] ?? 255;
          continue;
        }
        for (let c = 0; c < 3; c++) {
          pixels[out + c] = Math.round(sample[gray ? 0 : c] * 255 / highest);
        }
        pixels[out + 3] = channels === 2 || channels === 4 ? Math.round(sample[channels - 1] * 255 / highest)
          : clear?.every((value, c) => value === sample[c]) ? 0 : 255;
      }
      above = at;
      at += pass.rowBytes;
    }
  }
  return { width, height, pixels };
}

/** The picture ready to compress: each row with the filter that leaves the smallest numbers. */
function filterRows(pixels: Uint8Array, width: number, height: number): Uint8Array {
  const stride = width * 4;
  const out = new Uint8Array(height * (stride + 1));
  const rows = Array.from({ length: 5 }, () => new Uint8Array(stride));
  for (let y = 0; y < height; y++) {
    const at = y * stride;
    const sums = [0, 0, 0, 0, 0];
    for (let i = 0; i < stride; i++) {
      const value = pixels[at + i];
      const left = i >= 4 ? pixels[at + i - 4] : 0;
      const up = y ? pixels[at + i - stride] : 0;
      const upLeft = i >= 4 && y ? pixels[at + i - stride - 4] : 0;
      rows[0][i] = value;
      rows[1][i] = value - left;
      rows[2][i] = value - up;
      rows[3][i] = value - ((left + up) >> 1);
      rows[4][i] = value - paeth(left, up, upLeft);
      for (let f = 0; f < 5; f++) sums[f] += rows[f][i] < 128 ? rows[f][i] : 256 - rows[f][i];
    }
    const best = sums.indexOf(Math.min(...sums));
    out[y * (stride + 1)] = best;
    out.set(rows[best], y * (stride + 1) + 1);
  }
  return out;
}

function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(body.length + 12);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  view.setUint32(body.length + 8, crc32(out.subarray(4, body.length + 8)));
  return out;
}

/** An 8-bit RGBA PNG. */
export function writePng(pixels: Uint8Array, width: number, height: number): Uint8Array {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 6], 8);
  const parts = [
    Uint8Array.from(SIGNATURE),
    chunk("IHDR", header),
    chunk("IDAT", zlibSync(filterRows(pixels, width, height))),
    chunk("IEND", new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}
