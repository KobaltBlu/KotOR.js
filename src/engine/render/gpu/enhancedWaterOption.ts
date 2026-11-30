/**
 * The Enhanced Water graphics option (Advanced Graphics menu). Off by
 * default: water draws the way the original game draws it.
 */
export const INI_ENHANCED_WATER = 'Graphics Options.Enhanced Water';
export const DEFAULT_ENHANCED_WATER = 0;

export function enhancedWaterEnabled(ini: { getProperty(key: string): unknown } | null | undefined): boolean {
  const raw = ini?.getProperty(INI_ENHANCED_WATER);
  if(raw === undefined || raw === null || raw === '') return !!DEFAULT_ENHANCED_WATER;
  return String(raw) !== '0' && String(raw).toLowerCase() !== 'false';
}
