/**
 * Scale Menus (GUI Options): menus grow to fill the screen's height instead
 * of keeping their original size. Stored in the INI as 1 or 0. Unset follows
 * the game: TSL's menus scale, K1's don't.
 *
 * @file menuScalingOption.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";

export const INI_MENU_SCALING = 'Graphics Options.Scale Menus';

export function menuScalingDefault(): boolean {
  return GameState.GameKey === GameEngineType.TSL;
}

export function getMenuScaling(): boolean {
  const raw = GameState.iniConfig?.getProperty?.(INI_MENU_SCALING);
  if(raw === undefined || raw === null || raw === '') return menuScalingDefault();
  const value = Number(raw);
  return Number.isFinite(value) ? value !== 0 : menuScalingDefault();
}

/** Save the setting and fit the open menus to it. Closed ones follow when they are next shown. */
export function setMenuScaling(on: boolean): void {
  if(on === getMenuScaling()) return;
  GameState.iniConfig?.setProperty?.(INI_MENU_SCALING, on ? 1 : 0);
  GameState.MenuManager?.Resize?.();
}
