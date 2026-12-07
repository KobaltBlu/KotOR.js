/**
 * Recolours the fully transparent texels of DXT5 (BC3) data to the colour of
 * the nearest visible texel.
 *
 * The game's art keys its transparent texels to pure green. Drawn texel for
 * pixel the key never shows, but a linear filter between a visible texel and a
 * transparent one mixes it into the edge, leaving a green fringe. With the
 * transparent texels carrying their neighbour's colour, filtering only softens
 * the edge. Visible texels are left exactly as they were.
 *
 * Mixed blocks point each transparent texel at a palette entry a visible texel
 * of the same block uses; fully transparent blocks take the colour of the
 * nearest visible texel in the image.
 *
 * @file bc3TransparentColor.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

const BLOCK_BYTES = 16;

/** The eight alpha values a BC3 alpha block encodes. */
function alphaPalette(a0: number, a1: number): number[] {
  const p = [a0, a1];
  if (a0 > a1) {
    for (let i = 1; i < 7; i++) p.push(((7 - i) * a0 + i * a1) / 7);
  } else {
    for (let i = 1; i < 5; i++) p.push(((5 - i) * a0 + i * a1) / 5);
    p.push(0, 255);
  }
  return p;
}

/** Per texel of a block, whether its alpha is zero. */
function transparentTexels(data: Uint8Array, at: number): boolean[] {
  const palette = alphaPalette(data[at], data[at + 1]);
  // 48 bits of 3-bit indices, low texel first.
  let lo = data[at + 2] | (data[at + 3] << 8) | (data[at + 4] << 16);
  let hi = data[at + 5] | (data[at + 6] << 8) | (data[at + 7] << 16);
  const out: boolean[] = [];
  for (let i = 0; i < 16; i++) {
    const index = i < 8 ? (lo >> (3 * i)) & 7 : (hi >> (3 * (i - 8))) & 7;
    out.push(palette[index] < 0.5);
  }
  return out;
}

function colorIndex(data: Uint8Array, at: number, texel: number): number {
  return (data[at + 12 + (texel >> 2)] >> ((texel & 3) * 2)) & 3;
}

function setColorIndex(data: Uint8Array, at: number, texel: number, index: number): void {
  const byte = at + 12 + (texel >> 2);
  const shift = (texel & 3) * 2;
  data[byte] = (data[byte] & ~(3 << shift)) | (index << shift);
}

/** A block's four colours as RGB565, in BC3's always four-colour mode. */
function colorPalette565(data: Uint8Array, at: number): number[] {
  const c0 = data[at + 8] | (data[at + 9] << 8);
  const c1 = data[at + 10] | (data[at + 11] << 8);
  const split = (c: number) => [(c >> 11) & 31, (c >> 5) & 63, c & 31];
  const a = split(c0);
  const b = split(c1);
  const mix = (wa: number, wb: number) => {
    const r = Math.round((wa * a[0] + wb * b[0]) / 3);
    const g = Math.round((wa * a[1] + wb * b[1]) / 3);
    const bl = Math.round((wa * a[2] + wb * b[2]) / 3);
    return (r << 11) | (g << 5) | bl;
  };
  return [c0, c1, mix(2, 1), mix(1, 2)];
}

/**
 * Recolour the transparent texels of one BC3 mip level in place. Returns
 * whether anything changed.
 */
export function recolorBC3TransparentTexels(data: Uint8Array, width: number, height: number): boolean {
  const bw = Math.max(1, Math.ceil(width / 4));
  const bh = Math.max(1, Math.ceil(height / 4));
  if (data.length < bw * bh * BLOCK_BYTES) return false;
  const tw = bw * 4;
  const th = bh * 4;
  // Per texel: its colour (RGB565) where visible, -1 where transparent.
  const color = new Int32Array(tw * th).fill(-1);
  const transparent: boolean[][] = [];
  let changed = false;

  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      const at = (by * bw + bx) * BLOCK_BYTES;
      const clear = transparentTexels(data, at);
      transparent.push(clear);
      const palette = colorPalette565(data, at);
      for (let i = 0; i < 16; i++) {
        if (clear[i]) continue;
        color[(by * 4 + (i >> 2)) * tw + bx * 4 + (i & 3)] = palette[colorIndex(data, at, i)];
      }
    }
  }

  // Nearest visible colour for every texel, spreading outward from the art.
  const nearest = Int32Array.from(color);
  let frontier: number[] = [];
  for (let i = 0; i < nearest.length; i++) if (nearest[i] >= 0) frontier.push(i);
  if (!frontier.length) return false;
  while (frontier.length) {
    const next: number[] = [];
    for (const i of frontier) {
      const x = i % tw;
      const y = (i / tw) | 0;
      const spread = (n: number) => {
        if (nearest[n] < 0) { nearest[n] = nearest[i]; next.push(n); }
      };
      if (x > 0) spread(i - 1);
      if (x < tw - 1) spread(i + 1);
      if (y > 0) spread(i - tw);
      if (y < th - 1) spread(i + tw);
    }
    frontier = next;
  }

  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      const at = (by * bw + bx) * BLOCK_BYTES;
      const clear = transparent[by * bw + bx];
      if (!clear.some(Boolean)) continue;
      const texel = (i: number) => (by * 4 + (i >> 2)) * tw + bx * 4 + (i & 3);
      if (clear.every(Boolean)) {
        // No visible texel to borrow a palette entry from: one flat colour.
        const c = nearest[texel(5)];
        data[at + 8] = data[at + 10] = c & 0xff;
        data[at + 9] = data[at + 11] = (c >> 8) & 0xff;
        data[at + 12] = data[at + 13] = data[at + 14] = data[at + 15] = 0;
        changed = true;
        continue;
      }
      for (let i = 0; i < 16; i++) {
        if (!clear[i]) continue;
        // The visible texel of this block closest to this one.
        let best = -1;
        let bestDist = Infinity;
        for (let j = 0; j < 16; j++) {
          if (clear[j]) continue;
          const d = Math.abs((i & 3) - (j & 3)) + Math.abs((i >> 2) - (j >> 2));
          if (d < bestDist) { bestDist = d; best = j; }
        }
        const index = colorIndex(data, at, best);
        if (colorIndex(data, at, i) !== index) {
          setColorIndex(data, at, i, index);
          changed = true;
        }
      }
    }
  }
  return changed;
}

/**
 * Pull the key green out of art that has no green of its own, in place.
 *
 * The cursor art was drawn against the key and the compressor fitted its edge
 * blocks between the art and the key, so outline texels, opaque or nearly
 * clear, came out green-tinted. Each colour endpoint's green is capped at the
 * larger of its red and blue (the usual spill suppression), and texels between
 * the endpoints follow. Blue, white, cyan and black art is left as it was.
 * Returns whether anything changed.
 */
export function despillBC3(data: Uint8Array, width: number, height: number): boolean {
  const bw = Math.max(1, Math.ceil(width / 4));
  const bh = Math.max(1, Math.ceil(height / 4));
  if (data.length < bw * bh * BLOCK_BYTES) return false;
  let changed = false;
  for (let b = 0; b < bw * bh; b++) {
    const at = b * BLOCK_BYTES;
    for (const off of [8, 10]) {
      const c = data[at + off] | (data[at + off + 1] << 8);
      const r = (c >> 11) & 31;
      const g = (c >> 5) & 63;
      const bl = c & 31;
      // Green has six bits, red and blue five.
      const cap = Math.max(r, bl) * 2 + 1;
      if (g <= cap) continue;
      const next = (r << 11) | (Math.min(g, cap) << 5) | bl;
      data[at + off] = next & 0xff;
      data[at + off + 1] = next >> 8;
      changed = true;
    }
  }
  return changed;
}
