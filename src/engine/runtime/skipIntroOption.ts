/**
 * Skip intro (GUI Options): start at the main menu, without the logo movies
 * and the legal screen. Stored in the INI as 1 or 0, off unless set.
 *
 * `skip-intro` in the page URL overrides the option for as long as it is
 * there, and is never saved: `?key=kotor&skip-intro` skips, `skip-intro=0`
 * plays the intro even when the option is on.
 *
 * @file skipIntroOption.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { GameState } from "@engine/runtime/GameState";

export const INI_SKIP_INTRO = 'Game Options.Skip Intro';
export const URL_SKIP_INTRO = 'skip-intro';
export const SKIP_INTRO_DEFAULT = false;

/** Reads an INI value: unset or junk is the default, otherwise anything but 0 is on. */
export function parseSkipIntro(raw: unknown): boolean {
  if(raw === undefined || raw === null || raw === '') return SKIP_INTRO_DEFAULT;
  const value = Number(raw);
  return Number.isFinite(value) ? value !== 0 : SKIP_INTRO_DEFAULT;
}

/** What the URL's `skip-intro` asks for; undefined when it isn't there. */
export function skipIntroFromUrl(search: string = typeof location === 'undefined' ? '' : location.search): boolean | undefined {
  const value = new URLSearchParams(search).get(URL_SKIP_INTRO);
  if(value === null) return undefined;
  return !['0', 'false', 'off', 'no'].includes(value.trim().toLowerCase());
}

/** The saved option, as the GUI Options menu shows it. */
export function getSkipIntro(): boolean {
  return parseSkipIntro(GameState.iniConfig?.getProperty?.(INI_SKIP_INTRO));
}

/** Whether this start goes straight to the main menu: the URL if it says, else the saved option. */
export function shouldSkipIntro(): boolean {
  return skipIntroFromUrl() ?? getSkipIntro();
}

export function setSkipIntro(on: boolean): void {
  GameState.iniConfig?.setProperty?.(INI_SKIP_INTRO, on ? 1 : 0);
}
