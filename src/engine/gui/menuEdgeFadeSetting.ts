/**
 * Fade menu edges (GUI Options, TSL): TSL's 4:3 main menu scene and load
 * screen art fade into the menu void at their sides instead of ending in a
 * hard line. Stored in the INI as 1 or 0, off unless set to 1.
 *
 * @file menuEdgeFadeSetting.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { GameState } from "@engine/runtime/GameState";

export const INI_MENU_EDGE_FADE = 'Game Options.Fade Menu Edges';
export const MENU_EDGE_FADE_DEFAULT = false;

/** Reads an INI value: unset or junk is the default, otherwise anything but 0 is on. */
export function parseMenuEdgeFade(raw: unknown): boolean {
  if(raw === undefined || raw === null || raw === '') return MENU_EDGE_FADE_DEFAULT;
  const value = Number(raw);
  return Number.isFinite(value) ? value !== 0 : MENU_EDGE_FADE_DEFAULT;
}

export function getMenuEdgeFade(): boolean {
  return parseMenuEdgeFade(GameState.iniConfig?.getProperty?.(INI_MENU_EDGE_FADE));
}

export function setMenuEdgeFade(on: boolean): void {
  GameState.iniConfig?.setProperty?.(INI_MENU_EDGE_FADE, on ? 1 : 0);
}
