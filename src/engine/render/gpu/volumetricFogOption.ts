/**
 * The Volumetric Fog graphics option (Advanced Graphics menu). Off by
 * default: areas draw the standard linear fog.
 */
export const INI_VOLUMETRIC_FOG = 'Graphics Options.Volumetric Fog';
export const DEFAULT_VOLUMETRIC_FOG = 0;

export function volumetricFogEnabled(ini: { getProperty(key: string): unknown } | null | undefined): boolean {
  const raw = ini?.getProperty(INI_VOLUMETRIC_FOG);
  if(raw === undefined || raw === null || raw === '') return !!DEFAULT_VOLUMETRIC_FOG;
  return String(raw) !== '0' && String(raw).toLowerCase() !== 'false';
}
