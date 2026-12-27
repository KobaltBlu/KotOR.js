/**
 * The Graphics menu's brightness slider maps to a display gamma like the original's gamma ramp.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';

import {
  brightnessGamma,
  brightnessToSlider,
  DEFAULT_BRIGHTNESS,
  INI_BRIGHTNESS,
  normalizeBrightness,
  readBrightness,
  sliderToBrightness,
} from '@engine/render/gpu/brightnessOption';

describe('brightnessOption', () => {
  it('runs the gamma from 2.0 (darkest) to 0.23 (brightest), about 1 at the default', () => {
    expect(brightnessGamma(0)).toBeCloseTo(2.0, 6);
    expect(brightnessGamma(100)).toBeCloseTo(0.23, 6);
    expect(brightnessGamma(DEFAULT_BRIGHTNESS)).toBeCloseTo(0.9911, 4);
    expect(brightnessGamma(80)).toBeLessThan(brightnessGamma(20));
    // TSL draws a setting 15 steps brighter, up to the brightest.
    expect(brightnessGamma(57, true)).toBeCloseTo(brightnessGamma(72), 6);
    expect(brightnessGamma(95, true)).toBeCloseTo(0.23, 6);
  });

  it('normalizes stored values to whole numbers in 0..100', () => {
    expect(normalizeBrightness(undefined)).toBe(DEFAULT_BRIGHTNESS);
    expect(normalizeBrightness('')).toBe(DEFAULT_BRIGHTNESS);
    expect(normalizeBrightness('abc')).toBe(DEFAULT_BRIGHTNESS);
    expect(normalizeBrightness('42')).toBe(42);
    expect(normalizeBrightness(-5)).toBe(0);
    expect(normalizeBrightness(250)).toBe(100);
    expect(normalizeBrightness(33.6)).toBe(34);
  });

  it('reads the INI Brightness key', () => {
    const ini = { getProperty: (key: string) => (key === INI_BRIGHTNESS ? 70 : undefined) };
    expect(readBrightness(ini)).toBe(70);
    expect(readBrightness(null)).toBe(DEFAULT_BRIGHTNESS);
  });

  it('round-trips between the slider position and the stored brightness', () => {
    for (const b of [0, 1, 25, 57, 99, 100]) {
      expect(sliderToBrightness(brightnessToSlider(b))).toBe(b);
    }
    expect(sliderToBrightness(1.5)).toBe(100);
    expect(sliderToBrightness(-1)).toBe(0);
    expect(sliderToBrightness(NaN)).toBe(DEFAULT_BRIGHTNESS);
  });
});
