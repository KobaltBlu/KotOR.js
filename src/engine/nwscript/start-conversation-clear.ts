import { isCreature } from "@engine/module/guards/isCreature";
import type { GameObject } from "@engine/module/GameObject";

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
