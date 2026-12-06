/**
 * The menu void's fog layers drift at their own speeds and wrap within one
 * tile; its shaders bind what the renderers supply.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { reflectBindings } from '@gpu';
import {
  GUI_FOG_DRIFT, GUI_HYPERSPACE_SECONDS, GUI_MOTE_LAYERS, GUI_STAR_LAYERS, GUI_STAR_PERIOD_CELLS, GUI_VOID_PALETTE,
  fogScrollOffsets, hyperspaceWarp, moteOffsets, starOffsets,
} from '@engine/gui/guiVoid';
import voidSource from '@engine/render/gpu/shaders/odysseyGuiVoid.wgsl';
import bakeSource from '@engine/render/gpu/shaders/odysseyGuiVoidBake.wgsl';
import guiSource from '@engine/render/gpu/shaders/odysseyGui.wgsl';

const names = (source: string) => reflectBindings(source).map((b) => `${b.group}:${b.binding}:${b.name}`);

describe('fogScrollOffsets', () => {
  it('starts every layer at the tile origin', () => {
    expect(fogScrollOffsets(0)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('moves each layer at its own drift and stays within one tile', () => {
    const seconds = 37;
    const out = fogScrollOffsets(seconds);
    GUI_FOG_DRIFT.forEach(([vx, vy], layer) => {
      expect(out[layer * 2]).toBeCloseTo(((seconds * vx) % 1 + 1) % 1, 10);
      expect(out[layer * 2 + 1]).toBeCloseTo(((seconds * vy) % 1 + 1) % 1, 10);
    });
    for (const value of fogScrollOffsets(123456.789)) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('gives the layers different drifts so they slide past each other', () => {
    const keys = new Set(GUI_FOG_DRIFT.map(([x, y]) => `${x},${y}`));
    expect(keys.size).toBe(GUI_FOG_DRIFT.length);
  });

  it('writes into the array it is given', () => {
    const out = [9, 9, 9, 9, 9, 9];
    expect(fogScrollOffsets(10, out)).toBe(out);
    expect(out[0]).toBeCloseTo(10 * GUI_FOG_DRIFT[0][0], 10);
  });
});

describe('starOffsets', () => {
  it('drifts nearer layers faster, for parallax', () => {
    const speeds = GUI_STAR_LAYERS.map(({ drift, cellPixels }) => Math.hypot(drift[0], drift[1]) * cellPixels);
    expect(speeds[0]).toBeLessThan(speeds[1]);
    expect(speeds[1]).toBeLessThan(speeds[2]);
  });

  it('wraps within the star period, where the field repeats', () => {
    const seconds = GUI_STAR_PERIOD_CELLS / GUI_STAR_LAYERS[0].drift[0] + 3;
    const out = starOffsets(seconds);
    expect(out[0]).toBeCloseTo(3 * GUI_STAR_LAYERS[0].drift[0], 6);
    for (const value of out) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(GUI_STAR_PERIOD_CELLS);
    }
  });
});

describe('moteOffsets', () => {
  it('rises, with nearer dust crossing the screen faster', () => {
    const speeds = GUI_MOTE_LAYERS.map(({ drift, cellPixels }) => drift[1] * cellPixels);
    for (const { drift } of GUI_MOTE_LAYERS) expect(drift[1]).toBeGreaterThan(Math.abs(drift[0]));
    expect(speeds[0]).toBeLessThan(speeds[1]);
    expect(speeds[1]).toBeLessThan(speeds[2]);
  });

  it('wraps within the cell period and writes into the array it is given', () => {
    const out = [9, 9, 9, 9, 9, 9];
    expect(moteOffsets(GUI_STAR_PERIOD_CELLS / GUI_MOTE_LAYERS[0].drift[1] + 2, out)).toBe(out);
    expect(out[1]).toBeCloseTo(2 * GUI_MOTE_LAYERS[0].drift[1], 6);
    for (const value of out) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(GUI_STAR_PERIOD_CELLS);
    }
  });
});

describe('void palette', () => {
  it("leaves KotOR's steel as drawn and grades TSL warmer", () => {
    expect(GUI_VOID_PALETTE.kotor.grade).toBe(0);
    const [r, , b] = GUI_VOID_PALETTE.tsl.color;
    expect(r).toBeGreaterThan(b);
    expect(GUI_VOID_PALETTE.tsl.grade).toBeGreaterThan(0);
    expect(GUI_VOID_PALETTE.tsl.grade).toBeLessThanOrEqual(1);
  });
});

describe('hyperspaceWarp', () => {
  it('is full as the menu opens and eases out to nothing', () => {
    expect(hyperspaceWarp(0)).toBe(1);
    const mid = hyperspaceWarp(GUI_HYPERSPACE_SECONDS / 2);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(0.5);
    expect(hyperspaceWarp(GUI_HYPERSPACE_SECONDS)).toBe(0);
    expect(hyperspaceWarp(10)).toBe(0);
  });

  it('stays off before the first open', () => {
    expect(hyperspaceWarp(Number.POSITIVE_INFINITY)).toBe(0);
    expect(hyperspaceWarp(Number.NaN)).toBe(0);
    expect(hyperspaceWarp(-1)).toBe(0);
  });
});

describe('menu void shaders', () => {
  it('the void samples the fog and ray maps with their own samplers', () => {
    expect(names(voidSource)).toEqual([
      '0:0:params', '0:1:fogVolume', '0:2:godRayMap', '0:3:voidSampler', '0:4:raySampler',
    ]);
  });

  it('the bake writes the fog volume, the ray map and the edge noise', () => {
    expect(names(bakeSource)).toEqual(['0:0:bake', '0:1:fogOut', '0:2:raysOut', '0:3:edgeOut']);
    for (const entry of ['bake_fog', 'bake_rays', 'bake_edge']) expect(bakeSource).toContain(`fn ${entry}(`);
  });

  it('the GUI reads the baked edge noise through a wrapping sampler', () => {
    expect(names(guiSource)).toEqual([
      '0:0:borderMap', '0:1:highlightMap', '0:2:guiSampler', '0:3:edgeNoise', '0:4:repeatSampler',
    ]);
    // The edge fade no longer evaluates noise per pixel.
    expect(guiSource).not.toMatch(/simplex3d/);
  });
});
