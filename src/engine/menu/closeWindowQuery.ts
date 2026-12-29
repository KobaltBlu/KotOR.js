import { AutoPauseState } from "@engine/enums/engine/AutoPauseState";
import { EngineState } from "@engine/enums/engine/EngineState";
import { isMultiplayer } from "@engine/multiplayer/multiplayerRole";
import { GameState } from "@engine/runtime/GameState";

const TLK_REALLY_QUIT = 42348;

/** Whether a game is under way that closing the window would throw away. */
export function isGameUnderWay(): boolean {
  return !!GameState.module;
}

/**
 * The window is about to close during a game: pause, leave free look and ask
 * first. Returns whether the window has to stay open for the answer; `quit`
 * runs once the player agrees.
 */
export function askBeforeClosing(quit: () => void): boolean {
  if(!isGameUnderWay()) return false;
  const confirm = GameState.MenuManager?.InGameConfirm;
  if(!confirm) return false;

  GameState.controls?.leaveFreeLook?.();
  const paused = !isMultiplayer() && GameState.State === EngineState.RUNNING;
  if(paused) GameState.AutoPauseManager.SetPausedByCombat(true, AutoPauseState.Generic);
  const resume = () => {
    if(paused && GameState.State === EngineState.PAUSED) GameState.AutoPauseManager.SetPausedByCombat(false);
  };
  confirm.showConfirmDialog(TLK_REALLY_QUIT, quit, resume);
  if(confirm.isVisible()) return true;
  resume();
  return false;
}
