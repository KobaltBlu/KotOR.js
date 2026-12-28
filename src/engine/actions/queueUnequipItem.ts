import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { ActionType } from "@core/enums/actions/ActionType";
import { CombatActionType } from "@core/enums/combat/CombatActionType";
import { GameState } from "@engine/runtime/GameState";
import type { Creature } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";

/** "You cannot unequip armor during combat!" */
export const FEEDBACK_UNEQUIP_ARMOR_IN_COMBAT = 0xc2;

/** A script's order to take an item off, as both games queue it. */
export function queueUnequipItem(creature: Creature, item: Item, instant: boolean): void {
  if(!creature.getCommadable()) return;

  const inCombat = !!creature.combatData?.combatState && !!creature.combatRound;
  if(inCombat && creature.equipment.ARMOR === item){
    if(creature.isPartyMember()){
      GameState.FeedbackMessageManager?.SendFeedbackMessage(FEEDBACK_UNEQUIP_ARMOR_IN_COMBAT);
    }
    return;
  }

  // An order already waiting for this item is changed, not joined by another.
  if(creature.combatRound?.scheduledActionList?.some((action) =>
    action.actionType === CombatActionType.ITEM_UNEQUIP && action.item === item
  )) return;
  const queued = creature.actionQueue.find((action) =>
    action.type === ActionType.ActionUnequipItem && action.getParameter(0) === item
  );
  if(queued){
    queued.setParameter(2, ActionParameterType.INT, instant ? 1 : 0);
    return;
  }

  if(inCombat){
    creature.combatRound.addUnequipAction(item, instant);
    return;
  }
  const action = new GameState.ActionFactory.ActionUnequipItem();
  action.setParameter(0, ActionParameterType.DWORD, item);
  action.setParameter(1, ActionParameterType.DWORD, undefined);
  action.setParameter(2, ActionParameterType.INT, instant ? 1 : 0);
  creature.actionQueue.add(action);
}
