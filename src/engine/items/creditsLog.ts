import type { GameObject } from "@engine/module/game-object/GameObject";
import { GameState } from "@engine/runtime/GameState";

/** "Acquired N Credits" */
export const FEEDBACK_CREDITS_GAINED = 0x94;
/** "Lost N Credits" */
export const FEEDBACK_CREDITS_LOST = 0x95;

/** The log tells what the character the player controls really gained or lost. */
export function logCreditsChange(creature: GameObject | undefined, change: number): void {
  if(!change || !creature || creature !== GameState.PartyManager?.getCurrentPlayer?.()) return;
  GameState.FeedbackMessageManager?.SendFeedbackMessage?.(
    change > 0 ? FEEDBACK_CREDITS_GAINED : FEEDBACK_CREDITS_LOST, [String(Math.abs(change))]
  );
}
