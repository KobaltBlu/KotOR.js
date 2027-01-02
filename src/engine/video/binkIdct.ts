/**
 * BinkIDCT class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file BinkIDCT.ts
 * @see https://github.com/FFmpeg/FFmpeg/blob/release/3.4/libavcodec/binkdsp.c
 * @autthor Lachjames <https://github.com/Lachjames> (Ported from FFmpeg)
 * @author KobaltBlu <https://github.com/KobaltBlu> (Modified for KotOR JS)
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
// Note: Arithmetic and constants follow the C reference closely to preserve behavior.

// IDCT constants - pre-computed for better performance
const A1 = 2896; // (1/sqrt(2))<<12
const A2 = 2217;
const A3 = 3784;
const A4 = -5352;

/** Columns of the block being transformed. Never used by two blocks at once. */
const temp = new Int32Array(64);

/** First pass: each column of the block into temp. */
function idctColumns(src: Int32Array): void {
  for (let i = 0; i < 8; i++) {
    if ((src[i + 8] | src[i + 16] | src[i + 24] | src[i + 32] | src[i + 40] | src[i + 48] | src[i + 56]) === 0) {
      const v = src[i];
      temp[i] = v;
      temp[i + 8] = v;
      temp[i + 16] = v;
      temp[i + 24] = v;
      temp[i + 32] = v;
      temp[i + 40] = v;
      temp[i + 48] = v;
      temp[i + 56] = v;
      continue;
    }

    const s0 = src[i];
    const s1 = src[i + 8];
    const s2 = src[i + 16];
    const s3 = src[i + 24];
    const s4 = src[i + 32];
    const s5 = src[i + 40];
    const s6 = src[i + 48];
    const s7 = src[i + 56];

    const a0 = s0 + s4;
    const a1 = s0 - s4;
    const a2 = s2 + s6;
    const a3 = Math.imul(A1, s2 - s6) >> 11;
    const a4 = s5 + s3;
    const a5 = s5 - s3;
    const a6 = s1 + s7;
    const a7 = s1 - s7;
    const b0 = a4 + a6;
    const b1 = Math.imul(A3, a5 + a7) >> 11;
    const b2 = (Math.imul(A4, a5) >> 11) - b0 + b1;
    const b3 = (Math.imul(A1, a6 - a4) >> 11) - b2;
    const b4 = (Math.imul(A2, a7) >> 11) + b3 - b1;

    temp[i] = a0 + a2 + b0;
    temp[i + 8] = a1 + a3 - a2 + b2;
    temp[i + 16] = a1 - a3 + a2 + b3;
    temp[i + 24] = a0 - a2 - b4;
    temp[i + 32] = a0 - a2 + b4;
    temp[i + 40] = a1 - a3 + a2 - b3;
    temp[i + 48] = a1 + a3 - a2 - b2;
    temp[i + 56] = a0 + a2 - b0;
  }
}

// Second pass: each row, rounded, into the picture. A byte array keeps the low 8 bits
// of what it is given, which is the modulo-256 wrap the encoder relies on.
export function idctPut(dest: Uint8Array, destStride: number, block: Int32Array, destOff = 0): void {
  idctColumns(block);
  for (let r = 0, o = destOff; r < 64; r += 8, o += destStride) {
    const s0 = temp[r];
    const s1 = temp[r + 1];
    const s2 = temp[r + 2];
    const s3 = temp[r + 3];
    const s4 = temp[r + 4];
    const s5 = temp[r + 5];
    const s6 = temp[r + 6];
    const s7 = temp[r + 7];

    const a0 = s0 + s4;
    const a1 = s0 - s4;
    const a2 = s2 + s6;
    const a3 = Math.imul(A1, s2 - s6) >> 11;
    const a4 = s5 + s3;
    const a5 = s5 - s3;
    const a6 = s1 + s7;
    const a7 = s1 - s7;
    const b0 = a4 + a6;
    const b1 = Math.imul(A3, a5 + a7) >> 11;
    const b2 = (Math.imul(A4, a5) >> 11) - b0 + b1;
    const b3 = (Math.imul(A1, a6 - a4) >> 11) - b2;
    const b4 = (Math.imul(A2, a7) >> 11) + b3 - b1;

    dest[o] = (a0 + a2 + b0 + 0x7F) >> 8;
    dest[o + 1] = (a1 + a3 - a2 + b2 + 0x7F) >> 8;
    dest[o + 2] = (a1 - a3 + a2 + b3 + 0x7F) >> 8;
    dest[o + 3] = (a0 - a2 - b4 + 0x7F) >> 8;
    dest[o + 4] = (a0 - a2 + b4 + 0x7F) >> 8;
    dest[o + 5] = (a1 - a3 + a2 - b3 + 0x7F) >> 8;
    dest[o + 6] = (a1 + a3 - a2 - b2 + 0x7F) >> 8;
    dest[o + 7] = (a0 + a2 - b0 + 0x7F) >> 8;
  }
}

export function idctAdd(dest: Uint8Array, destStride: number, block: Int32Array, destOff = 0): void {
  idctColumns(block);
  for (let r = 0, o = destOff; r < 64; r += 8, o += destStride) {
    const s0 = temp[r];
    const s1 = temp[r + 1];
    const s2 = temp[r + 2];
    const s3 = temp[r + 3];
    const s4 = temp[r + 4];
    const s5 = temp[r + 5];
    const s6 = temp[r + 6];
    const s7 = temp[r + 7];

    const a0 = s0 + s4;
    const a1 = s0 - s4;
    const a2 = s2 + s6;
    const a3 = Math.imul(A1, s2 - s6) >> 11;
    const a4 = s5 + s3;
    const a5 = s5 - s3;
    const a6 = s1 + s7;
    const a7 = s1 - s7;
    const b0 = a4 + a6;
    const b1 = Math.imul(A3, a5 + a7) >> 11;
    const b2 = (Math.imul(A4, a5) >> 11) - b0 + b1;
    const b3 = (Math.imul(A1, a6 - a4) >> 11) - b2;
    const b4 = (Math.imul(A2, a7) >> 11) + b3 - b1;

    dest[o] += (a0 + a2 + b0 + 0x7F) >> 8;
    dest[o + 1] += (a1 + a3 - a2 + b2 + 0x7F) >> 8;
    dest[o + 2] += (a1 - a3 + a2 + b3 + 0x7F) >> 8;
    dest[o + 3] += (a0 - a2 - b4 + 0x7F) >> 8;
    dest[o + 4] += (a0 - a2 + b4 + 0x7F) >> 8;
    dest[o + 5] += (a1 - a3 + a2 - b3 + 0x7F) >> 8;
    dest[o + 6] += (a1 + a3 - a2 - b2 + 0x7F) >> 8;
    dest[o + 7] += (a0 + a2 - b0 + 0x7F) >> 8;
  }
}

/** idctAdd for a block with nothing but its DC term: every pixel moves by the same amount. */
export function idctAddDC(dest: Uint8Array, destStride: number, dc: number, destOff: number): void {
  const v = (dc + 0x7F) >> 8;
  if ((v & 0xFF) === 0) return;
  for (let i = 0, o = destOff; i < 8; i++, o += destStride) {
    dest[o] += v;
    dest[o + 1] += v;
    dest[o + 2] += v;
    dest[o + 3] += v;
    dest[o + 4] += v;
    dest[o + 5] += v;
    dest[o + 6] += v;
    dest[o + 7] += v;
  }
}

export function scaleBlock(src: Uint8Array, dst: Uint8Array, dstStride: number): void {
  // Expand 8x8 into 16x16 with pixel replication (each pixel -> 2x2); no subarray
  for (let j = 0; j < 8; j++) {
    const srcOff = j * 8;
    for (let repRow = 0; repRow < 2; repRow++) {
      const base = (j * 2 + repRow) * dstStride;
      for (let i = 0; i < 8; i++) {
        const v = src[srcOff + i];
        dst[base + i * 2 + 0] = v;
        dst[base + i * 2 + 1] = v;
      }
    }
  }
}

export function addPixels8(pixels: Uint8Array, block: Int16Array, lineSize: number, pixelsOff = 0): void {
  let p = pixelsOff; let b = 0;
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 8; j++) {
      const idx = p + j;
      // Modulo-256 add, same as idctAdd.
      pixels[idx] = (pixels[idx] + block[b++]) & 0xFF;
    }
    p += lineSize;
  }
}
