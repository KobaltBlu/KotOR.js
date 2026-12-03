import type { INIConfig } from "@engine/runtime/INIConfig";

/**
 * Gameplay options menu settings, read from the INI where they apply.
 */
export const INI_AUTO_LEVEL_UP_NPCS = 'Game Options.Auto Level Up NPCs';
export const INI_COMBAT_MOVEMENT = 'Game Options.Combat Movement';
export const INI_REVERSE_INGAME_YAXIS = 'Game Options.Reverse Ingame YAxis';
export const INI_POINTER_LOCK = 'Game Options.Pointer Lock';

type IniReader = Pick<INIConfig, 'getProperty'> | null | undefined;

function iniFlag(ini: IniReader, key: string, fallback: boolean): boolean {
  const raw = ini?.getProperty(key);
  if(raw === undefined || raw === null || raw === '') return fallback;
  return Number(raw) === 1;
}

/** Auto Level Up NPCs: party members level themselves once they have the experience. */
export function isAutoLevelUpNPCs(ini: IniReader): boolean {
  return iniFlag(ini, INI_AUTO_LEVEL_UP_NPCS, false);
}

/** Combat Movement: the player may move their character while in combat mode (on by default). */
export function isCombatMovementEnabled(ini: IniReader): boolean {
  return iniFlag(ini, INI_COMBAT_MOVEMENT, true);
}

/** Reverse Ingame YAxis (TSL): moving the mouse up tilts the view up. */
export function isIngameYAxisReversed(ini: IniReader): boolean {
  return iniFlag(ini, INI_REVERSE_INGAME_YAXIS, false);
}

/** The mouse's vertical camera delta after Reverse Ingame YAxis. */
export function ingameMouseLookY(dy: number, ini: IniReader): number {
  return isIngameYAxisReversed(ini) ? -dy : dy;
}

/** Whether movement input is ignored for a creature: Combat Movement off and the creature in combat mode. */
export function isCombatMovementBlocked(
  creature: { combatData?: { combatState?: unknown } } | null | undefined,
  ini: IniReader
): boolean {
  return !!creature?.combatData?.combatState && !isCombatMovementEnabled(ini);
}

/**
 * Pointer Lock (off unless turned on): the game keeps the mouse the way a
 * native game does. The first click locks it, the game's own cursor moves by
 * relative motion and stops at the window's edges (so edge turning works),
 * and Esc gives the mouse back to the browser. Off, the mouse only locks
 * for a camera drag.
 */
export function isPointerLockEnabled(ini: IniReader): boolean {
  return iniFlag(ini, INI_POINTER_LOCK, false);
}
