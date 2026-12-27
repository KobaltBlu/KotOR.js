/** TSL's "Force Speed Effects" graphics option: the blur while Force Speed is active and in swoop races. */
export const INI_FORCE_SPEED = 'Graphics Options.ForceSpeed';

/** On unless the INI has it as 0. */
export function forceSpeedEffectEnabled(ini: { getProperty(key: string): unknown } | null | undefined): boolean {
  const raw = ini?.getProperty(INI_FORCE_SPEED);
  if (raw === undefined || raw === null || raw === '') return true;
  return Number(raw) !== 0;
}
