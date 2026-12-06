/**
 * Skip intro (GUI Options): start at the main menu, without the logo movies
 * and the legal screen. Stored in the INI as 1 or 0, off unless set.
 *
 * @file skipIntroSetting.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { GameState } from "@engine/runtime/GameState";

export const INI_SKIP_INTRO = 'Game Options.Skip Intro';
export const SKIP_INTRO_DEFAULT = false;

/** Reads an INI value: unset or junk is the default, otherwise anything but 0 is on. */
export function parseSkipIntro(raw: unknown): boolean {
  if(raw === undefined || raw === null || raw === '') return SKIP_INTRO_DEFAULT;
  const value = Number(raw);
  return Number.isFinite(value) ? value !== 0 : SKIP_INTRO_DEFAULT;
}

export function getSkipIntro(): boolean {
  return parseSkipIntro(GameState.iniConfig?.getProperty?.(INI_SKIP_INTRO));
}

export function setSkipIntro(on: boolean): void {
  GameState.iniConfig?.setProperty?.(INI_SKIP_INTRO, on ? 1 : 0);
}
