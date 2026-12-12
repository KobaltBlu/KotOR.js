/**
 * The Enhanced Water graphics option (Advanced Graphics menu). Off by
 * default: water draws the way the original game draws it.
 */
export const INI_ENHANCED_WATER = 'Graphics Options.Enhanced Water';
export const DEFAULT_ENHANCED_WATER = 0;

/**
 * The Water Refraction graphics option: with Enhanced Water on, the scene
 * under the water bends with the waves. Off by default.
 */
export const INI_WATER_REFRACTION = 'Graphics Options.Water Refraction';

function iniFlag(ini: { getProperty(key: string): unknown } | null | undefined, key: string, fallback: boolean): boolean {
  const raw = ini?.getProperty(key);
  if(raw === undefined || raw === null || raw === '') return fallback;
  return String(raw) !== '0' && String(raw).toLowerCase() !== 'false';
}

export function waterRefractionEnabled(ini: { getProperty(key: string): unknown } | null | undefined): boolean {
  return iniFlag(ini, INI_WATER_REFRACTION, false);
}

/**
 * The Water Ripples graphics option: with Enhanced Water on, rings spread
 * from characters in the water and here and there on still water. Off by
 * default.
 */
export const INI_WATER_RIPPLES = 'Graphics Options.Water Ripples';

export function waterRipplesEnabled(ini: { getProperty(key: string): unknown } | null | undefined): boolean {
  return iniFlag(ini, INI_WATER_RIPPLES, false);
}

/**
 * The Shoreline Foam graphics option: with Enhanced Water on, foam lines
 * lap in towards the shore and gather where the water meets it. Off by
 * default (enhanced water keeps its plain foam band).
 */
export const INI_WATER_FOAM = 'Graphics Options.Shoreline Foam';

export function waterFoamEnabled(ini: { getProperty(key: string): unknown } | null | undefined): boolean {
  return iniFlag(ini, INI_WATER_FOAM, false);
}

export function enhancedWaterEnabled(ini: { getProperty(key: string): unknown } | null | undefined): boolean {
  const raw = ini?.getProperty(INI_ENHANCED_WATER);
  if(raw === undefined || raw === null || raw === '') return !!DEFAULT_ENHANCED_WATER;
  return String(raw) !== '0' && String(raw).toLowerCase() !== 'false';
}
