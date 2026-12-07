/**
 * @jest-environment node
 *
 * The game keys transparent texels to green; filtered at an edge, the key
 * showed as a fringe around the cursor. Transparent texels now carry their
 * nearest visible neighbour's colour, and visible texels stay as they were.
 */
import { describe, expect, it } from '@jest/globals';
import { despillBC3, recolorBC3TransparentTexels } from '@engine/render/gpu/bc3TransparentColor';

const GREEN = 0x07e0;
const BLUE = 0x001f;
const RED = 0xf800;

/** A BC3 block: alpha endpoints 255/0 (index 0 = 255, 1 = 0), colours c0/c1. */
function block(opaque: boolean[], c0: number, c1: number, colorIdx: number[]): Uint8Array {
  const b = new Uint8Array(16);
  b[0] = 255; b[1] = 0;
  let bits = 0n;
  opaque.forEach((o, i) => { bits |= BigInt(o ? 0 : 1) << BigInt(3 * i); });
  for (let i = 0; i < 6; i++) b[2 + i] = Number((bits >> BigInt(8 * i)) & 0xffn);
  b[8] = c0 & 0xff; b[9] = c0 >> 8; b[10] = c1 & 0xff; b[11] = c1 >> 8;
  colorIdx.forEach((c, i) => { b[12 + (i >> 2)] |= c << ((i & 3) * 2); });
  return b;
}

/** Decoded per-texel 565 colour of a BC3 image (no interpolated entries used here). */
function colors(data: Uint8Array, bw: number, bh: number): number[][] {
  const out: number[][] = [];
  for (let y = 0; y < bh * 4; y++) out.push([]);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    const at = (by * bw + bx) * 16;
    const c = [data[at + 8] | (data[at + 9] << 8), data[at + 10] | (data[at + 11] << 8)];
    for (let i = 0; i < 16; i++) {
      const idx = (data[at + 12 + (i >> 2)] >> ((i & 3) * 2)) & 3;
      out[by * 4 + (i >> 2)][bx * 4 + (i & 3)] = idx < 2 ? c[idx] : -1;
    }
  }
  return out;
}

describe('recolorBC3TransparentTexels', () => {
  it('gives transparent texels in a mixed block a visible neighbour\'s colour', () => {
    // Left half opaque blue (c0), right half transparent green (c1).
    const opaque = Array.from({ length: 16 }, (_, i) => (i & 3) < 2);
    const idx = opaque.map((o) => (o ? 0 : 1));
    const data = block(opaque, BLUE, GREEN, idx);
    const alphaBefore = data.slice(0, 8);
    expect(recolorBC3TransparentTexels(data, 4, 4)).toBe(true);
    expect(colors(data, 1, 1).flat().every((c) => c === BLUE)).toBe(true);
    expect(data.slice(0, 8)).toEqual(alphaBefore);
  });

  it('leaves visible texels alone', () => {
    const opaque = Array.from({ length: 16 }, (_, i) => i !== 15);
    const idx = opaque.map((_, i) => (i % 2 ? 1 : 0));
    const data = block(opaque, BLUE, RED, idx);
    recolorBC3TransparentTexels(data, 4, 4);
    const after = colors(data, 1, 1).flat();
    for (let i = 0; i < 15; i++) expect(after[i]).toBe(i % 2 ? RED : BLUE);
  });

  it('fills a fully transparent block with the nearest visible colour', () => {
    const opaqueBlock = block(Array(16).fill(true), RED, RED, Array(16).fill(0));
    const clearBlock = block(Array(16).fill(false), GREEN, GREEN, Array(16).fill(0));
    const data = new Uint8Array(32);
    data.set(opaqueBlock, 0); data.set(clearBlock, 16);
    expect(recolorBC3TransparentTexels(data, 8, 4)).toBe(true);
    expect(colors(data, 2, 1).flat().every((c) => c === RED)).toBe(true);
  });

  it('changes nothing in an image with no visible texels', () => {
    const data = block(Array(16).fill(false), GREEN, GREEN, Array(16).fill(0));
    const before = data.slice();
    expect(recolorBC3TransparentTexels(data, 4, 4)).toBe(false);
    expect(data).toEqual(before);
  });
});

describe('despillBC3', () => {
  const NAVY = (3 << 11) | (2 << 5) | 8;
  const KEY = (1 << 11) | (63 << 5) | 1;
  const opaqueHalf = Array.from({ length: 16 }, (_, i) => (i & 3) < 2);

  it('caps the green of an endpoints of an edge block at their red or blue', () => {
    // An outline fitted between navy and the key: the 2/3 entry came out green.
    const data = block(opaqueHalf, NAVY, KEY, opaqueHalf.map((o) => (o ? 2 : 1)));
    expect(despillBC3(data, 4, 4)).toBe(true);
    const c1 = data[10] | (data[11] << 8);
    expect((c1 >> 5) & 63).toBeLessThanOrEqual(Math.max((c1 >> 11) & 31, c1 & 31) * 2 + 1);
    expect(data[8] | (data[9] << 8)).toBe(NAVY);
  });

  it('despills opaque blocks too, and leaves blue and cyan art alone', () => {
    const tinted = block(Array(16).fill(true), NAVY, KEY, Array(16).fill(2));
    expect(despillBC3(tinted, 4, 4)).toBe(true);
    const CYAN = (2 << 11) | (60 << 5) | 31;
    const art = block(Array(16).fill(true), NAVY, CYAN, Array(16).fill(0));
    const before = art.slice();
    expect(despillBC3(art, 4, 4)).toBe(false);
    expect(art).toEqual(before);
  });
});
