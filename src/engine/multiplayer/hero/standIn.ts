import { GameState } from "@engine/runtime/GameState";

/** A companion plays the main character's part for a while. The guests' heroes are wherever the main character is, out of the game. */
export function isStandInLeading(): boolean {
  return (GameState.PartyManager.SwitchedPlayerNPC ?? -1) >= 0;
}
