import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { ActionType } from "@core/enums/actions/ActionType";
import { CombatActionType } from "@core/enums/combat/CombatActionType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";
import type { Creature } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";

const INVENTORY_SLOT_BODY = 1;

/** Head, body, right hand, left hand: what is already worn there stays put. */
const KEEP_WORN_SLOTS = [0, 1, 4, 5];

/** "Armor cannot be changed during combat." */
export const FEEDBACK_ARMOR_IN_COMBAT = 0xc1;

/**
 * A script's order to equip an item, as both games queue it.
 * inventorySlot is the script's INVENTORY_SLOT_* number; TSL adds 18 and 19 for
 * the second weapon set.
 */
export function queueEquipItem(creature: Creature, item: Item, inventorySlot: number, instant: boolean): void {
  const lastSlot = GameState.GameKey === GameEngineType.TSL ? 19 : 17;
  if(!(inventorySlot >= 0 && inventorySlot <= lastSlot)) return;
  const slot = 1 << inventorySlot;

  if(KEEP_WORN_SLOTS.includes(inventorySlot) && Object.values(creature.equipment).includes(item)) return;
  if(!creature.getCommadable()) return;

  const inCombat = !!creature.combatData?.combatState && !!creature.combatRound;
  if(inCombat && inventorySlot === INVENTORY_SLOT_BODY){
    if(creature.isPartyMember()){
      GameState.FeedbackMessageManager?.SendFeedbackMessage(FEEDBACK_ARMOR_IN_COMBAT);
    }
    return;
  }

  // An order already waiting for this slot or this item is changed, not joined by another.
  const planned = creature.combatRound?.scheduledActionList?.find((action) =>
    action.actionType === CombatActionType.ITEM_EQUIP && (action.inventorySlot === slot || action.item === item)
  );
  if(planned){
    planned.item = item;
    planned.inventorySlot = slot;
    return;
  }
  const queued = creature.actionQueue.find((action) =>
    action.type === ActionType.ActionEquipItem && (action.getParameter(1) === slot || action.getParameter(0) === item)
  );
  if(queued){
    queued.setParameter(0, ActionParameterType.DWORD, item);
    queued.setParameter(1, ActionParameterType.INT, slot);
    queued.setParameter(2, ActionParameterType.INT, instant ? 1 : 0);
    return;
  }

  if(inCombat){
    creature.combatRound.addEquipAction(item, slot, instant);
    return;
  }
  const action = new GameState.ActionFactory.ActionEquipItem();
  action.setParameter(0, ActionParameterType.DWORD, item);
  action.setParameter(1, ActionParameterType.INT, slot);
  action.setParameter(2, ActionParameterType.INT, instant ? 1 : 0);
  creature.actionQueue.add(action);
}
