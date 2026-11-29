/**
 * Force Sight (TSL videoeffects.2da EnableForceSight): the scene draws as
 * its luminance times FORCE_SIGHT_DESATURATION, characters and doors draw
 * after the rest of the scene, and every creature but a droid glows with a
 * colour picked by its good / evil alignment.
 */

/** Luminance scale of desaturated surfaces (and of the fog colour). */
export const FORCE_SIGHT_DESATURATION = 0.65;

/** Greyscale weights. */
export const FORCE_SIGHT_LUMINANCE = [0.3, 0.59, 0.11] as const;

/** Racial type whose creatures never glow (RACIAL_TYPE_DROID). */
export const FORCE_SIGHT_NO_GLOW_RACE = 5;

export interface ForceGlowColor { r: number; g: number; b: number; a: number }

/** Luminance of a colour times the desaturation factor. */
export function forceSightGrey(r: number, g: number, b: number): number {
  return (r * FORCE_SIGHT_LUMINANCE[0] + g * FORCE_SIGHT_LUMINANCE[1] + b * FORCE_SIGHT_LUMINANCE[2]) * FORCE_SIGHT_DESATURATION;
}

/**
 * Glow alpha pulse at a millisecond clock: 0.75 + 0.25 sin, one cycle per
 * 256 eighth-milliseconds steps (about two seconds).
 */
export function forceSightPulse(ms: number): number {
  const step = Math.round(ms / 8) & 0xff;
  return Math.sin(step * 0.024639944) * 0.25 + 0.75;
}

/**
 * Glow colour for a good / evil alignment (0 dark .. 100 light): above 60 it
 * runs from pale grey to blue, 50-60 from white to pale, 40-50 from pale to
 * white, and at or below 40 from pale to red. Alpha is 0 at 40 and 60,
 * 0.5 at 50 and 1 at either end.
 */
export function forceGlowColor(goodEvil: number): ForceGlowColor {
  const rep = Math.trunc(goodEvil);
  const pale = (t: number) => (1 - t) * FORCE_SIGHT_DESATURATION;
  if (rep > 60) {
    const t = (rep - 60) / 40;
    return { r: t * 0.01 + pale(t), g: t * 0.05 + pale(t), b: 1, a: t };
  }
  if (rep > 40) {
    if (rep >= 50) {
      const t = 1 - (rep - 50) / 10;
      return { r: pale(t) + t, g: pale(t) + t, b: 0.9, a: t * 0.5 };
    }
    const t = (rep - 40) / 10;
    return { r: 1, g: pale(t) + t, b: pale(t) + t, a: t * 0.5 };
  }
  const t = (40 - rep) / 40;
  return { r: 1, g: t * 0.05 + pale(t), b: t * 0.01 + pale(t), a: t };
}
