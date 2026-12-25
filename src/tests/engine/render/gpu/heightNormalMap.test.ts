/**
 * @jest-environment node
 *
 * Height bump maps turned into normal maps: slopes to the next column and row,
 * wrapping, and the averaged smaller levels that flatten far away.
 */
import { describe, expect, it } from "@jest/globals";
import { halveNormals, heightMapSide, heightNormalLevels, heightsToNormals } from "@engine/render/gpu/heightNormalMap";

const texel = (data: Uint8Array, i: number): number[] => Array.from(data.subarray(i * 4, i * 4 + 4));

describe("heightsToNormals", () => {
  it("points a flat surface straight out and keeps the height in alpha", () => {
    const flat = heightsToNormals(new Uint8Array(16).fill(90), 4, 4, 1)!;
    expect(texel(flat.data, 5)).toEqual([128, 128, 255, 90]);
  });

  it("leans green against a rise to the right and red along a fall to the next row", () => {
    // Column 1 is one unit high: from column 0 the surface rises to the right.
    const ridge = heightsToNormals(Uint8Array.from([0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0]), 4, 4, 1)!;
    const lean = Math.SQRT1_2 * 127;
    expect(texel(ridge.data, 0).slice(0, 3)).toEqual([128, Math.trunc(lean + 128), Math.trunc(lean + 128)]);
    expect(texel(ridge.data, 1).slice(0, 3)).toEqual([128, Math.trunc(128 - lean), Math.trunc(lean + 128)]);
    const step = heightsToNormals(Uint8Array.from([255, 255, 0, 0]), 2, 2, 1)!;
    expect(texel(step.data, 0)[0]).toBe(Math.trunc(lean + 128));
    // The last row wraps to the first, a rise.
    expect(texel(step.data, 2)[0]).toBe(Math.trunc(128 - lean));
  });

  it("scales the slope by bumpmapscaling", () => {
    const heights = Uint8Array.from([0, 51, 0, 51]);
    const [, soft] = texel(heightsToNormals(heights, 2, 2, 1)!.data, 0);
    const [, hard] = texel(heightsToNormals(heights, 2, 2, 5)!.data, 0);
    expect(soft).toBe(Math.trunc(0.2 / Math.sqrt(1.04) * 127 + 128));
    expect(hard).toBe(Math.trunc(Math.SQRT1_2 * 127 + 128));
  });

  it("converts at a power of two, or one less, and gives up on any other size", () => {
    expect([32, 33, 1, 48, 0].map(heightMapSide)).toEqual([32, 32, 1, 0, 0]);
    expect(heightsToNormals(new Uint8Array(48 * 32), 48, 32, 1)).toBeNull();
    const odd = heightsToNormals(new Uint8Array(33 * 32), 33, 32, 1)!;
    expect([odd.width, odd.height]).toEqual([32, 32]);
  });
});

describe("smaller levels", () => {
  it("averages directions, leans half as much at 4x4 and lies flat below", () => {
    // Every texel leaning the same way: halving keeps the direction until 4x4.
    const data = new Uint8Array(16 * 16 * 4);
    for (let i = 0; i < 256; i++) data.set([217, 128, 217, 100], i * 4);
    const eight = halveNormals({ data, width: 16, height: 16 });
    const four = halveNormals(eight);
    const two = halveNormals(four);
    const one = halveNormals(two);
    expect(texel(eight.data, 0)[0]).toBeGreaterThan(215);
    expect(texel(four.data, 0)[0]).toBeGreaterThan(180);
    expect(texel(four.data, 0)[0]).toBeLessThan(190);
    expect(texel(two.data, 0)).toEqual([128, 128, 255, 100]);
    expect(texel(one.data, 0)).toEqual([128, 128, 255, 100]);
  });

  it("goes down to one texel", () => {
    expect(heightNormalLevels(new Uint8Array(32 * 32), 32, 32, 1)!.map((l) => l.width)).toEqual([32, 16, 8, 4, 2, 1]);
  });
});
