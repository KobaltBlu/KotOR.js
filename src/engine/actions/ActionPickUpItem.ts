import { Action } from "@engine/actions/Action";
import { ActionParameterType, ActionStatus, ActionType } from "@core/enums";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import { GameState } from "@engine/runtime/GameState";
import type { Item } from "@engine/module/Item";
import type { Creature } from "@engine/module/creature/Creature";
import { GameObjectConstant } from "@core/enums/module/GameObjectConstant";
import { notifyModuleItemAcquired } from "@engine/actions/itemTransfer";

import { isCreature } from "@engine/module/guards/isCreature";
import { isItem } from "@engine/module/guards/isItem";

/** How close the creature has to be to take the item. */
const REACH = 1.1;
/** Further off than this it runs. */
const RUN_DISTANCE = 2;
const REACH_DOWN_SECONDS = 1.5;

/**
 * ActionPickUpItem class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file ActionPickUpItem.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class ActionPickUpItem extends Action {

  private animQueued = false;

  constructor( actionId: number = -1, groupId: number = -1 ){
    super(actionId, groupId);
    this.type = ActionType.ActionPickUpItem;

    //PARAMS
    // 0 - dword: oItem (item object id)
    // 1 - dword: oTargetAreaOrInventory (target container/area id, or 0x7f000000 for ground)
    // 2 - int: bDisplayStatus (status feedback broadcast flag)
  }

  update(delta?: number): ActionStatus {
    if(!isCreature(this.owner)){
      return ActionStatus.FAILED;
    }

    const oItem = this.getParameter<Item>(0);

    // Someone else may have taken it while this creature was on the way.
    if(!isItem(oItem) || !oItem.placedInWorld || this.owner.isDead()){
      return ActionStatus.FAILED;
    }

    if(this.owner.position.distanceTo(oItem.position) > REACH){
      this.walkUpTo(this.owner, oItem);
      return ActionStatus.IN_PROGRESS;
    }

    if(!this.animQueued){
      this.animQueued = true;
      this.owner.setFacingObject(oItem);
      const playAnim = new GameState.ActionFactory.ActionPlayAnimation(undefined, this.groupId);
      playAnim.setParameter(0, ActionParameterType.INT, ModuleCreatureAnimState.GET_LOW);
      playAnim.setParameter(1, ActionParameterType.FLOAT, 1.0);
      playAnim.setParameter(2, ActionParameterType.FLOAT, REACH_DOWN_SECONDS);
      this.owner.actionQueue.addFront(playAnim);
      return ActionStatus.IN_PROGRESS;
    }

    this.owner.force = 0;
    this.owner.speed = 0;
    this.owner.setFacingObject(oItem);

    oItem.placedInWorld = false;
    oItem.area?.detachObject(oItem);

    if(oItem.model){
      oItem.model.removeFromParent();
    }

    if(GameState.PartyManager.party.indexOf(this.owner) >= 0){
      const item = GameState.InventoryManager.acquireItem(oItem);
      if(item) notifyModuleItemAcquired(item);
    }else{
      this.owner.addItem(oItem);
    }

    return ActionStatus.COMPLETE;
  }

  /** Walk, or run from further off, to a spot a metre short of the item. */
  private walkUpTo(owner: Creature, item: Item){
    const goal = owner.position.clone().sub(item.position).normalize().add(item.position);
    if(!owner.area?.isPointWalkable(goal)) goal.copy(item.position);

    const move = new GameState.ActionFactory.ActionMoveToPoint(undefined, this.groupId);
    move.setParameter(0, ActionParameterType.FLOAT, goal.x);
    move.setParameter(1, ActionParameterType.FLOAT, goal.y);
    move.setParameter(2, ActionParameterType.FLOAT, goal.z);
    move.setParameter(3, ActionParameterType.DWORD, owner.area?.id);
    move.setParameter(4, ActionParameterType.DWORD, GameObjectConstant.OBJECT_INVALID);
    move.setParameter(5, ActionParameterType.INT, owner.position.distanceTo(item.position) < RUN_DISTANCE ? 0 : 1);
    move.setParameter(6, ActionParameterType.FLOAT, 0.05);
    owner.actionQueue.addFront(move);
  }

}
