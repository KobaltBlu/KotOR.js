/**
 * The Brightness graphics option (the Graphics menu's gamma slider).
 *
 * The INI stores 0..100. Like the original's display gamma ramp, the whole
 * frame (scene, GUI and the first game's movies) goes through output = input ^ gamma, the
 * gamma running from 2.0 (darkest) at 0 to 0.23 (brightest) at 100. The
 * default, 57, is about 1: the picture as drawn.
 */
export const INI_BRIGHTNESS = 'Graphics Options.Brightness';
export const DEFAULT_BRIGHTNESS = 57;

const DARKEST_GAMMA = 2.0;
const BRIGHTEST_GAMMA = 0.23;

/** A stored brightness as a whole number in 0..100 (the default when missing or unreadable). */
export function normalizeBrightness(value: unknown): number {
  if (value === undefined || value === null || value === '') return DEFAULT_BRIGHTNESS;
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_BRIGHTNESS;
  return Math.min(100, Math.max(0, Math.round(n)));
}

/** TSL draws every setting this much brighter than K1. */
const TSL_BRIGHTER = 15;

/** The display gamma exponent for a brightness (0..100). */
export function brightnessGamma(brightness: number, tsl: boolean = false): number {
  const t = Math.min(100, normalizeBrightness(brightness) + (tsl ? TSL_BRIGHTER : 0)) / 100;
  return DARKEST_GAMMA + (BRIGHTEST_GAMMA - DARKEST_GAMMA) * t;
}

/** The INI's brightness (0..100). */
export function readBrightness(ini: { getProperty(key: string): unknown } | null | undefined): number {
  return normalizeBrightness(ini?.getProperty(INI_BRIGHTNESS));
}

/** The slider's thumb position (0..1) for a brightness, and back. */
export function brightnessToSlider(brightness: number): number {
  return normalizeBrightness(brightness) / 100;
}

export function sliderToBrightness(position: number): number {
  const p = Number.isFinite(position) ? Math.min(1, Math.max(0, position)) : DEFAULT_BRIGHTNESS / 100;
  return Math.round(p * 100);
}
