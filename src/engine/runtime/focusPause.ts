/**
 * The game pauses while its window is not the active one, and carries on when
 * it is again (unless the player had paused it already).
 *
 * The original games have no option for this. `focus-pause=0` in the page URL
 * keeps the game running in the background (streaming, testing in a second
 * window), and so does `Pause When Unfocused=0` under [Game Options] in the
 * INI. The URL wins over the INI and is never saved.
 *
 * @file focusPause.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { AudioEngine } from "@engine/audio/AudioEngine";
import { EngineState } from "@engine/enums/engine/EngineState";
import { isMultiplayer } from "@engine/multiplayer/multiplayerRole";
import { GameState } from "@engine/runtime/GameState";

export const INI_FOCUS_PAUSE = 'Game Options.Pause When Unfocused';
export const URL_FOCUS_PAUSE = 'focus-pause';

/** What the URL's `focus-pause` asks for; undefined when it isn't there. */
export function focusPauseFromUrl(search: string = typeof location === 'undefined' ? '' : location.search): boolean | undefined {
  const value = new URLSearchParams(search).get(URL_FOCUS_PAUSE);
  if(value === null) return undefined;
  return !['0', 'false', 'off', 'no'].includes(value.trim().toLowerCase());
}

/** On unless the URL or the INI turns it off. */
export function isFocusPauseEnabled(): boolean {
  const fromUrl = focusPauseFromUrl();
  if(fromUrl !== undefined) return fromUrl;
  const raw = GameState.iniConfig?.getProperty?.(INI_FOCUS_PAUSE);
  return raw === undefined || raw === null || raw === '' || Number(raw) !== 0;
}

let holding = false;
let wasPaused = false;

/** The window is inactive and the game stands still for it, conversations included. */
export function isHeldForFocus(): boolean {
  return holding && GameState.State === EngineState.PAUSED;
}

/** The window became the active one, or stopped being it. */
export function onWindowFocusChange(focused: boolean): void {
  if(!focused){
    // A take being recorded must not stop, nor a game that others are playing.
    if(holding || isMultiplayer() || AudioEngine.isCapturing || !isFocusPauseEnabled()) return;
    if(GameState.VideoManager?.isMoviePlaying?.()){
      GameState.VideoManager.holdForFocus?.(true);
      return;
    }
    if(!GameState.module) return;
    holding = true;
    wasPaused = GameState.State === EngineState.PAUSED;
    GameState.State = EngineState.PAUSED;
    AudioEngine.HoldAllSounds(true);
    return;
  }
  GameState.VideoManager?.holdForFocus?.(false);
  if(!holding) return;
  const stillPaused = GameState.State === EngineState.PAUSED;
  holding = false;
  AudioEngine.HoldAllSounds(false);
  if(stillPaused && !wasPaused) GameState.State = EngineState.RUNNING;
}
