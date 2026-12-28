import { describe, expect, it } from '@jest/globals';
import { FILM_GLOW_LINES, FILM_GLOW_LOOK, GpuFilmGlow, NO_FILM_GLOW, filmGlowSizes, strongestGlow } from '@engine/render/gpu/GpuFilmGlow';

describe('film glow', () => {
  it('blurs copies of the same number of lines whatever the resolution, so the glow is as wide in each', () => {
    expect(filmGlowSizes(1920, 1080)[0]).toEqual([480, FILM_GLOW_LINES]);
    expect(filmGlowSizes(3840, 2160)).toEqual(filmGlowSizes(1920, 1080));
    expect(filmGlowSizes(3440, 1440)[0]).toEqual([645, FILM_GLOW_LINES]);
  });

  it('never makes a copy larger than the picture, or empty', () => {
    expect(filmGlowSizes(320, 200)[0]).toEqual([320, 200]);
    for (const [w, h] of filmGlowSizes(3, 2)) expect(Math.min(w, h)).toBeGreaterThanOrEqual(1);
  });

  it('shows the stronger of the option and a filter in each part, not both added up', () => {
    expect(strongestGlow(FILM_GLOW_LOOK, NO_FILM_GLOW)).toEqual(FILM_GLOW_LOOK);
    expect(strongestGlow({ halation: 0.4, diffusion: 0.3 }, { halation: 0.2, diffusion: 0.8 })).toEqual({ halation: 0.4, diffusion: 0.8 });
  });

  it('runs only while there is glow on either side of a split', () => {
    const device = { createShaderModule: () => ({}), createSampler: () => ({}), createBuffer: () => ({}) } as unknown as GPUDevice;
    const glow = new GpuFilmGlow(device);
    expect(glow.enabled).toBe(false);
    glow.set(FILM_GLOW_LOOK);
    expect(glow.enabled).toBe(true);
    glow.set(NO_FILM_GLOW, FILM_GLOW_LOOK, 0.5);
    expect(glow.enabled).toBe(true);
    // Without a split there is no other side.
    glow.set(NO_FILM_GLOW, FILM_GLOW_LOOK);
    expect(glow.enabled).toBe(false);
  });
});
