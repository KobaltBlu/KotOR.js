/**
 * Space menus (GUI Options): stars and a jump to lightspeed in the menu void,
 * over the steel fog. Stored in the INI as 1 or 0, on unless set to 0.
 *
 * @file spaceMenuSetting.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { GameState } from "@engine/runtime/GameState";

export const INI_SPACE_MENUS = 'Game Options.Space Menus';
export const SPACE_MENUS_DEFAULT = true;

/** Reads an INI value: unset or junk is the default, otherwise anything but 0 is on. */
export function parseSpaceMenus(raw: unknown): boolean {
  if(raw === undefined || raw === null || raw === '') return SPACE_MENUS_DEFAULT;
  const value = Number(raw);
  return Number.isFinite(value) ? value !== 0 : SPACE_MENUS_DEFAULT;
}

export function getSpaceMenus(): boolean {
  return parseSpaceMenus(GameState.iniConfig?.getProperty?.(INI_SPACE_MENUS));
}

export function setSpaceMenus(on: boolean): void {
  GameState.iniConfig?.setProperty?.(INI_SPACE_MENUS, on ? 1 : 0);
}
