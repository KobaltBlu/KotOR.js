/**
 * The Anti Aliasing graphics option (Advanced Graphics menu).
 *
 * The INI stores the sample count the player picked. WebGPU render targets
 * take 1 or 4 samples, so the menu offers Off and 4x, and any other stored
 * non-zero count (2, 6 or 8 from a retail INI) is drawn at 4x.
 */
export const INI_ANTI_ALIASING = 'Graphics Options.Anti Aliasing';
export const DEFAULT_ANTI_ALIAS = 0;

/** Sample counts the menu steps through. */
export const ANTI_ALIAS_MODES: ReadonlyArray<number> = [0, 4];

/** Snap a stored sample count to one the menu offers. */
export function normalizeAntiAliasMode(value: unknown): number {
  const mode = Math.floor(Number(value) || 0);
  return mode > 0 ? 4 : 0;
}

/** MSAA sample count for the scene targets: 1 (off) or 4. */
export function antiAliasSampleCount(ini: { getProperty(key: string): unknown } | null | undefined): 1 | 4 {
  const raw = ini?.getProperty(INI_ANTI_ALIASING);
  const mode = raw === undefined || raw === null || raw === '' ? DEFAULT_ANTI_ALIAS : normalizeAntiAliasMode(raw);
  return mode > 0 ? 4 : 1;
}
