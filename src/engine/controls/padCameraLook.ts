import { EngineMode } from "@engine/enums/engine/EngineMode";
import { EngineState } from "@engine/enums/engine/EngineState";

/**
 * Whether the right stick may turn and tilt the chase camera this frame.
 *
 * The camera follows the stick in play and while paused, the same as the
 * keyboard camera keys, so the player can look around a paused fight. It
 * stays off outside normal play and while a menu other than the in-game
 * overlay has focus.
 */
export function padCameraLookAllowed(state: EngineState, mode: EngineMode, overlayHasFocus: boolean): boolean {
  if(state != EngineState.RUNNING && state != EngineState.PAUSED) return false;
  return mode == EngineMode.INGAME && overlayHasFocus;
}
