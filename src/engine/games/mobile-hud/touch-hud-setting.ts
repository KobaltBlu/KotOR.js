import { GameState } from "@engine/runtime/GameState";
import { INI_TOUCH_HUD, TouchHudMode } from "@engine/games/mobile-hud/touch-hud-mode";

/**
 * When the touch HUD is used. Stored in the INI so it survives reloads.
 *
 * @file touch-hud-setting.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export { INI_TOUCH_HUD, TouchHudMode, TOUCH_HUD_MODE_NAMES } from "@engine/games/mobile-hud/touch-hud-mode";

let coarsePointer: MediaQueryList | undefined;

/**
 * Whether Auto can be chosen. Touch screen detection misses too many
 * devices, so until it is reliable a stored Auto reads as Off.
 */
export const TOUCH_HUD_AUTO_ENABLED = false;

/** Off unless the INI says otherwise. */
export function getTouchHudMode(): TouchHudMode {
  const raw = GameState.iniConfig?.getProperty?.(INI_TOUCH_HUD);
  if(raw === undefined || raw === null || raw === '') return TouchHudMode.Off;
  const v = Number(raw);
  if(v === TouchHudMode.Auto) return TOUCH_HUD_AUTO_ENABLED ? v : TouchHudMode.Off;
  return v === TouchHudMode.On || v === TouchHudMode.Off ? v : TouchHudMode.Off;
}

export function setTouchHudMode(mode: TouchHudMode){
  GameState.iniConfig?.setProperty?.(INI_TOUCH_HUD, mode);
  GameState.iniConfig?.save?.();
}

/** Reads "on", "off" or 1-2 (and "auto" or 0 once Auto is enabled); undefined when it is none of those. */
export function parseTouchHudMode(raw: string | undefined): TouchHudMode | undefined {
  switch((raw ?? '').trim().toLowerCase()){
    case 'auto': case '0': return TOUCH_HUD_AUTO_ENABLED ? TouchHudMode.Auto : undefined;
    case 'on': case '1': return TouchHudMode.On;
    case 'off': case '2': return TouchHudMode.Off;
    default: return undefined;
  }
}

/** A touch screen is the main pointer. */
export function isTouchScreen(): boolean {
  if(typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  if(!coarsePointer) coarsePointer = window.matchMedia('(pointer: coarse)');
  return !!coarsePointer.matches;
}

/** Whether the touch HUD should be showing now. */
export function touchHudWanted(mode: TouchHudMode = getTouchHudMode(), touch: boolean = isTouchScreen()): boolean {
  if(mode === TouchHudMode.On) return true;
  if(mode === TouchHudMode.Off) return false;
  return touch;
}
