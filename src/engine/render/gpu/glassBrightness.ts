/**
 * How bright glass reflections are drawn. A planar reflection on glass stands
 * in for the envmap an artist gave the glass, so it is scaled to show as much
 * light as that envmap: gain = envmap mean / scene mean, both as the side of
 * the glass being seen. The scene mean comes from the room's reflection probe
 * (a fixed capture, so the gain holds still as the camera moves) or, without
 * one, from the reflection itself, smoothed. Changes ease in over a fraction
 * of a second rather than jumping.
 */

/** Up to this gain the reflection shows at full strength. */
export const GLASS_FULL_GAIN = 4;
/**
 * From GLASS_FULL_GAIN to this gain the glass fades to its envmap (or probe);
 * at and past it the envmap shows alone, as a reflection that dark is not
 * worth brightening. Matches GLASS_MAX_GAIN in odysseyStatic.wgsl.
 */
export const GLASS_MAX_GAIN = 8;
/** Below this mean luminance a scene counts as black. */
export const GLASS_BLACK = 1e-3;
/** Time constant of the gain's easing, in seconds. */
export const GLASS_GAIN_SECONDS = 0.4;
/** Largest step of time eased at once (a long frame or a paused tab). */
const MAX_STEP = 0.25;

/**
 * The gain for glass whose envmap shows `envmap` and whose scene shows
 * `scene` (mean luminance, the side being seen), or null while either is
 * unknown (below 0). A black scene keeps the envmap unless that is black too.
 */
export function glassGain(envmap: number, scene: number): number | null {
  if (!(envmap >= 0) || !(scene >= 0)) return null;
  if (scene < GLASS_BLACK) return envmap < GLASS_BLACK ? 1 : GLASS_MAX_GAIN;
  return Math.min(GLASS_MAX_GAIN, envmap / scene);
}

/**
 * Move `current` toward `target` over `seconds`, evenly in brightness ratio
 * (log space). A current below 0 (none yet) takes the target at once.
 */
export function easeGain(current: number, target: number, seconds: number): number {
  if (!(current > 0) || !(target > 0)) return target;
  const k = 1 - Math.exp(-Math.min(Math.max(seconds, 0), MAX_STEP) / GLASS_GAIN_SECONDS);
  return Math.exp(Math.log(current) + (Math.log(target) - Math.log(current)) * k);
}

/** The mip of a `width` x `height` reflection the fallback reads: the largest at most 64 texels across. */
export function glassMeasureLevel(width: number, height: number, levels: number): number {
  let level = 0;
  while (level < levels - 1 && Math.max(width >> level, height >> level) > 64) level++;
  return level;
}
