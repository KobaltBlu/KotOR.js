import { isCreature } from "@engine/module/guards/isCreature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { GameState } from "@engine/runtime/GameState";
import { EngineMode } from "@engine/enums/engine/EngineMode";

/**
 * True while a conversation is taking place (what GetIsConversationActive
 * reports).
 */
export function isConversationActive(): boolean {
  const cutscene = GameState.CutsceneManager;
  if(cutscene?.active && cutscene?.dialog && !cutscene?.ended){
    return true;
  }
  return GameState.Mode == EngineMode.DIALOG;
}

/**
 * ActionStartConversation clears the party leader's actions before the dialog
 * action is queued. TSL also clears the caller's own queue unless the script
 * passes bDontClearAllActions; K1 never clears the caller.
 */
export function clearActionsForStartConversation(
  caller: GameObject,
  partyLeader: GameObject | undefined,
  clearCaller: boolean,
): void {
  if(isCreature(partyLeader)){
    partyLeader.clearAllActions(true);
  }
  if(clearCaller && caller !== partyLeader){
    caller.clearAllActions(true);
  }
}

/**
 * The checks ActionStartConversation makes before it queues the dialog action.
 * The party leader's actions are always cleared. While a conversation is
 * taking place nothing is queued and the caller keeps its actions, so a script
 * fired from inside a dialog cannot restart that dialog once it ends.
 * Returns whether the dialog action should be queued.
 */
export function prepareStartConversation(
  caller: GameObject,
  partyLeader: GameObject | undefined,
  clearCaller: boolean,
): boolean {
  clearActionsForStartConversation(caller, partyLeader, false);
  if(isConversationActive()){
    return false;
  }
  if(clearCaller && caller !== partyLeader){
    caller.clearAllActions(true);
  }
  return true;
}
