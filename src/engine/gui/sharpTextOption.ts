/**
 * Sharp Text (GUI Options): text drawn larger than the game's font pictures
 * comes from font files instead (see realFontSheets.ts). Stored in the INI as
 * 1 or 0, off unless set to 1.
 *
 * @file sharpTextOption.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
import { GameState } from "@engine/runtime/GameState";

export const INI_SHARP_TEXT = 'Graphics Options.Sharp Text';
export const SHARP_TEXT_DEFAULT = false;

/** Reads an INI value: unset or junk is the default, otherwise anything but 0 is on. */
export function parseSharpText(raw: unknown): boolean {
  if(raw === undefined || raw === null || raw === '') return SHARP_TEXT_DEFAULT;
  const value = Number(raw);
  return Number.isFinite(value) ? value !== 0 : SHARP_TEXT_DEFAULT;
}

export function getSharpText(): boolean {
  return parseSharpText(GameState.iniConfig?.getProperty?.(INI_SHARP_TEXT));
}

export function setSharpText(on: boolean): void {
  GameState.iniConfig?.setProperty?.(INI_SHARP_TEXT, on ? 1 : 0);
}
