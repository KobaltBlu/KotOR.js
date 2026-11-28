import { describe, expect, it } from "@jest/globals";
import { dirtSlot, generateDirtPixels, valueNoiseField } from "@engine/managers/dirt/proceduralDirt";

const seeded = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

describe("procedural dirt", () => {
  it("maps MDL dirt textures to slots 0..2", () => {
    expect([undefined, 0, 1, 2, 3, 9].map(dirtSlot)).toEqual([0, 0, 0, 1, 2, 2]);
  });

  it("is null for an empty layer", () => {
    expect(generateDirtPixels({ argb: 0xffffffff, size: 0, formula: 0, func: 0 })).toBeNull();
  });

  it("keeps each channel below its ARGB maximum", () => {
    const pixels = generateDirtPixels({ argb: 0x40102000, size: 16, formula: 0, func: 0 }, seeded())!;
    expect(pixels.size).toBe(16);
    expect(pixels.data.length).toBe(16 * 16 * 4);
    for (let i = 0; i < pixels.data.length; i += 4) {
      expect(pixels.data[i]).toBeLessThan(0x10);
      expect(pixels.data[i + 1]).toBeLessThan(0x20);
      expect(pixels.data[i + 2]).toBe(0);
      expect(pixels.data[i + 3]).toBeLessThan(0x40);
    }
  });

  it("sums smooth noise fields for formula 1", () => {
    const field = valueNoiseField(32, 100, seeded(7));
    expect(Math.max(...field)).toBeLessThan(100);
    const pixels = generateDirtPixels({ argb: 0xff000000, size: 32, formula: 1, func: 0 }, seeded(3))!;
    expect(pixels.data.some((v, i) => i % 4 === 3 && v > 0)).toBe(true);
  });
});
