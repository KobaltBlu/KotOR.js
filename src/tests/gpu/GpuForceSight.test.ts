import { describe, expect, it } from '@jest/globals';
import { FORCE_SIGHT_DESATURATION, forceGlowColor, forceSightGrey, forceSightPulse } from '@engine/render/gpu/GpuForceSight';

describe('Force Sight', () => {
  it('greys a colour by luminance at 0.65', () => {
    expect(forceSightGrey(1, 1, 1)).toBeCloseTo(FORCE_SIGHT_DESATURATION);
    expect(forceSightGrey(1, 0, 0)).toBeCloseTo(0.3 * 0.65);
    expect(forceSightGrey(0, 1, 0)).toBeCloseTo(0.59 * 0.65);
    expect(forceSightGrey(0, 0, 1)).toBeCloseTo(0.11 * 0.65);
  });

  it('pulses the glow between 0.5 and 1 every 256 eighth-milliseconds', () => {
    expect(forceSightPulse(0)).toBeCloseTo(0.75);
    expect(forceSightPulse(256 * 8)).toBeCloseTo(0.75);
    const peak = Math.round(Math.PI / 2 / 0.024639944);
    expect(forceSightPulse(peak * 8)).toBeCloseTo(1, 3);
    for (let ms = 0; ms < 4000; ms += 37) {
      const v = forceSightPulse(ms);
      expect(v).toBeGreaterThanOrEqual(0.5);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it('glows blue for light side, red for dark side, white at neutral, faintest at 40 and 60', () => {
    expect(forceGlowColor(100)).toEqual({ r: expect.closeTo(0.01), g: expect.closeTo(0.05), b: 1, a: 1 });
    expect(forceGlowColor(60)).toMatchObject({ r: expect.closeTo(0.65), g: expect.closeTo(0.65), b: 0.9, a: expect.closeTo(0) });
    expect(forceGlowColor(61)).toMatchObject({ r: expect.closeTo(0.01 / 40 + 0.65 * 39 / 40), b: 1, a: expect.closeTo(1 / 40) });
    expect(forceGlowColor(55)).toMatchObject({ r: expect.closeTo(0.825), g: expect.closeTo(0.825), b: 0.9, a: expect.closeTo(0.25) });
    expect(forceGlowColor(50)).toMatchObject({ r: expect.closeTo(1), g: expect.closeTo(1), b: 0.9, a: expect.closeTo(0.5) });
    expect(forceGlowColor(45)).toMatchObject({ r: 1, g: expect.closeTo(0.825), b: expect.closeTo(0.825), a: expect.closeTo(0.25) });
    expect(forceGlowColor(40)).toMatchObject({ r: 1, g: expect.closeTo(0.65), b: expect.closeTo(0.65), a: expect.closeTo(0) });
    expect(forceGlowColor(0)).toEqual({ r: 1, g: expect.closeTo(0.05), b: expect.closeTo(0.01), a: 1 });
  });

  it('truncates fractional alignments', () => {
    expect(forceGlowColor(55.9)).toEqual(forceGlowColor(55));
  });
});
