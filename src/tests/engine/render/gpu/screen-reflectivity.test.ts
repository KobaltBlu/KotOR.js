/**
 * Which surfaces screen-space reflections may replace the envmap on.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import * as fs from 'fs';
import * as path from 'path';
import {
  NO_SCREEN_REFLECTIONS_FLAG,
  SSR_CURVATURE_END,
  SSR_CURVATURE_START,
  screenReflectivity,
} from '@engine/render/gpu/screenReflectivity';

const SHADER = fs.readFileSync(
  path.join(__dirname, '../../../../engine/render/gpu/shaders/odysseyStatic.wgsl'),
  'utf8',
);

describe('screen-space reflectivity', () => {
  it('keeps the envmap mask on a flat surface', () => {
    expect(screenReflectivity(0.8, 0, 0)).toBeCloseTo(0.8);
    expect(screenReflectivity(0.8, 0, SSR_CURVATURE_START)).toBeCloseTo(0.8);
  });

  it('writes nothing for a model that opts out, whatever the Force Sight flags', () => {
    expect(screenReflectivity(1, NO_SCREEN_REFLECTIONS_FLAG, 0)).toBe(0);
    expect(screenReflectivity(1, NO_SCREEN_REFLECTIONS_FLAG | 1 | 2, 0)).toBe(0);
    expect(screenReflectivity(1, 1 | 2, 0)).toBe(1);
  });

  it('fades out on tightly curved surfaces', () => {
    const mid = screenReflectivity(1, 0, (SSR_CURVATURE_START + SSR_CURVATURE_END) / 2);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(screenReflectivity(1, 0, SSR_CURVATURE_END)).toBe(0);
    expect(screenReflectivity(1, 0, 1)).toBe(0);
  });

  it('matches the shader', () => {
    expect(SHADER).toContain(`const SSR_CURVATURE_START = ${SSR_CURVATURE_START};`);
    expect(SHADER).toContain(`const SSR_CURVATURE_END = ${SSR_CURVATURE_END};`);
    expect(SHADER).toMatch(new RegExp(`params0\\.w \\+ 0\\.5\\) & ${NO_SCREEN_REFLECTIONS_FLAG}u\\) != 0u\\) \\{ surfaceReflectivity = 0\\.0; \\}`));
    // The curvature comes from the mesh normal, so bump maps do not fade it.
    expect(SHADER).toContain('fwidth(normalize(input.normal))');
  });
});
