/**
 * @jest-environment node
 *
 * The Anti Aliasing option is stored in the INI as a sample count. WebGPU
 * draws 1 or 4 samples, so the menu offers Off and 4x and any other stored
 * count (2, 6, 8 from a retail INI) draws at 4x.
 */
import { describe, expect, it } from "@jest/globals";
import {
  ANTI_ALIAS_MODES,
  INI_ANTI_ALIASING,
  antiAliasSampleCount,
  normalizeAntiAliasMode,
} from "@engine/render/gpu/antiAliasOption";

const ini = (value: unknown) => ({ getProperty: (key: string) => (key === INI_ANTI_ALIASING ? value : undefined) });

describe("antiAliasOption", () => {
  it("offers Off and 4x", () => {
    expect(ANTI_ALIAS_MODES).toEqual([0, 4]);
  });

  it("snaps stored sample counts to an offered mode", () => {
    expect(normalizeAntiAliasMode(0)).toBe(0);
    expect(normalizeAntiAliasMode("0")).toBe(0);
    expect(normalizeAntiAliasMode(2)).toBe(4);
    expect(normalizeAntiAliasMode("4")).toBe(4);
    expect(normalizeAntiAliasMode(8)).toBe(4);
    expect(normalizeAntiAliasMode("junk")).toBe(0);
  });

  it("reads the renderer sample count from the INI", () => {
    expect(antiAliasSampleCount(ini("0"))).toBe(1);
    expect(antiAliasSampleCount(ini("4"))).toBe(4);
    expect(antiAliasSampleCount(ini(6))).toBe(4);
    expect(antiAliasSampleCount(ini(undefined))).toBe(1);
    expect(antiAliasSampleCount(null)).toBe(1);
  });
});
