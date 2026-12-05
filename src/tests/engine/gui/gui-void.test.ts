/**
 * The menu void's fog layers drift at their own speeds and wrap within one
 * tile; its shaders bind what the renderers supply.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { reflectBindings } from '@gpu';
import { GUI_FOG_DRIFT, fogScrollOffsets } from '@engine/gui/guiVoid';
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
