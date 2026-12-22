/**
 * TSL area dirt: each ARE layer builds a cubic volume. DirtyFunc 1 sums three
 * perlin planes, anything else is random texels; every channel is that value
 * modulo the channel's ARGB maximum. The (load-swapped) formula decides
 * whether the dirt adds to or subtracts from the diffuse colour.
 */
import { describe, expect, it } from "@jest/globals";
import { DIRT_MAX_SIZE, dirtSlot, generateDirtVolume, perlinPlane } from "@engine/managers/dirt/proceduralDirt";

const seeded = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const seededRand = (seed = 1) => { const random = seeded(seed); return () => (random() * 32768) | 0; };

describe("procedural dirt", () => {
  it("maps MDL dirt textures to slots 0..2", () => {
    expect([undefined, 0, 1, 2, 3, 9].map(dirtSlot)).toEqual([0, 0, 0, 1, 2, 2]);
  });

  it("is null for an empty layer", () => {
    expect(generateDirtVolume({ argb: 0xffffffff, size: 0, formula: 0, func: 0 })).toBeNull();
  });

  it("builds a size³ RGBA volume, each channel below its ARGB maximum", () => {
    const volume = generateDirtVolume({ argb: 0x40102000, size: 8, formula: 0, func: 0 }, seeded())!;
    expect(volume.size).toBe(8);
    expect(volume.data.length).toBe(8 * 8 * 8 * 4);
    for (let i = 0; i < volume.data.length; i += 4) {
      expect(volume.data[i]).toBeLessThan(0x10);
      expect(volume.data[i + 1]).toBeLessThan(0x20);
      expect(volume.data[i + 2]).toBe(0);
      expect(volume.data[i + 3]).toBeLessThan(0x40);
    }
  });

  it("leaves alpha at zero when the ARGB has none (153HAR's grey dirt)", () => {
    const volume = generateDirtVolume({ argb: 0x00232323, size: 32, formula: 0, func: 1 }, seeded(5))!;
    let rgb = 0;
    for (let i = 0; i < volume.data.length; i += 4) {
      expect(volume.data[i + 3]).toBe(0);
      expect(volume.data[i]).toBeLessThan(0x23);
      expect(volume.data[i]).toBe(volume.data[i + 1]);
      rgb += volume.data[i];
    }
    expect(rgb).toBeGreaterThan(0);
  });

  it("chooses perlin from DirtyFunc, not the formula", () => {
    // Random texels draw once each; perlin draws only its octave grids
    // (4², 8² and 16² cells for each of three planes at size 16).
    const draws = (func: number, formula: number) => {
      let count = 0;
      const random = seeded(9);
      generateDirtVolume({ argb: 0x00ffffff, size: 16, formula, func }, () => { count++; return random(); });
      return count;
    };
    expect(draws(1, 0)).toBe(3 * (16 + 64 + 256));
    expect(draws(0, 1)).toBe(16 * 16 * 16);
  });

  it("adds for a stored formula of 1 and subtracts otherwise", () => {
    expect(generateDirtVolume({ argb: 0x00101010, size: 4, formula: 1, func: 0 })!.add).toBe(true);
    expect(generateDirtVolume({ argb: 0x00101010, size: 4, formula: 0, func: 0 })!.add).toBe(false);
  });

  it("caps the volume size", () => {
    expect(generateDirtVolume({ argb: 0, size: 4096, formula: 0, func: 0 }, seeded())!.size).toBe(DIRT_MAX_SIZE);
  });

  it("builds perlin planes from wrapping octaves around 127", () => {
    // Three octaves of zeros: three -127s, wrapped as a byte.
    const empty = (((-127 * 3) & 0xff) + 127) & 0xff;
    expect(perlinPlane(16, 0, seededRand()).every((v) => v === empty)).toBe(true);
    const plane = perlinPlane(32, 100, seededRand(3));
    expect(plane.length).toBe(32 * 32);
    expect(new Set(plane).size).toBeGreaterThan(8);
  });
});
