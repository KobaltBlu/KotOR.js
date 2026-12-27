import { GameState } from "@engine/runtime/GameState";
import { ModuleCreatureAnimState, ModuleItemProperty } from "@core/enums";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionType } from "@core/enums/actions/ActionType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { SSFType } from "@core/enums/resource/SSFType";
import { GameObjectConstant } from "@core/enums/module/GameObjectConstant";
import type { Item } from "@engine/module/Item";
import { notifyModuleItemLost } from "@engine/actions/itemTransfer";
import { GameObject } from "@engine/module/game-object/GameObject";
import { Utility } from "@core/utility/Utility";
import { Action } from "@engine/actions/Action";
import { MineSkillResult, reportMineCheck, resolveMineSetCheck, signalTrapTriggered } from "@engine/actions/mineSkill";
import { queueMoveIntoUseRange } from "@engine/actions/useRange";
import { SkillCheckName } from "@engine/enums/engine/SkillCheck";
import { startMineFuse } from "@engine/actions/minedObject";
import { holdsMineItem, takePlantedMine, type MineInventory } from "@engine/actions/mineItem";

import { isCreature } from "@engine/module/guards/isCreature";
import { isDoor } from "@engine/module/guards/isDoor";
import { isItem } from "@engine/module/guards/isItem";
import { isGameObject } from "@engine/module/guards/isGameObject";
import { isPlaceable } from "@engine/module/guards/isPlaceable";

/**
 * ActionSetMine class.
 * set-mine action
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file ActionSetMine.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export class ActionSetMine extends Action {

  bAnimQueued = false;
  oItem: Item;
  usedItem: boolean = false;

  constructor( actionId: number = -1, groupId: number = -1 ){
    super(actionId, groupId);
    this.type = ActionType.ActionSetMine;

    //PARAMS
    // 0 - dword: oItem (mine item object id to plant)
    // 1 - dword: oTarget (target door/placeable id, or OBJECT_INVALID for ground)
    // 2 - float: vTargetLocation.x (ground plant location x)
    // 3 - float: vTargetLocation.y (ground plant location y)
    // 4 - float: vTargetLocation.z (ground plant location z)
  }

  update(delta?: number): ActionStatus {

    this.oItem = this.getParameter<Item>(0);
    this.target = this.getParameter<GameObject>(1);
    const x = this.getParameter<number>(2);
    const y = this.getParameter<number>(3);
    const z = this.getParameter<number>(4);

    if(!isCreature(this.owner)){
      GameState.GUITimingBarManager?.stopFor?.(this.owner);
      return ActionStatus.FAILED;
    }
    // A mine already used up (or handed away) can't be planted.
    if(!isItem(this.oItem) || (!this.usedItem && !holdsMineItem(this.mineInventory(), this.oItem))){
      GameState.GUITimingBarManager?.stopFor?.(this.owner);
      return ActionStatus.FAILED;
    }

    const stopBar = () => GameState.GUITimingBarManager?.stopFor?.(this.owner);
    if(this.owner.area && !this.owner.area.canPartySetMines()){
      stopBar();
      return ActionStatus.FAILED;
    }

    const hasTarget = isGameObject(this.target);
    // A door or placeable is mined from where it is used, not from its centre:
    // the use point of a wide door can be further than arm's reach from it.
    if(hasTarget && queueMoveIntoUseRange(this.owner, this.target, this.groupId, { extraRange: 0.5 })){
      return ActionStatus.IN_PROGRESS;
    }

    const plantPos = { x: typeof x === 'number' ? x : this.owner.position.x, y: typeof y === 'number' ? y : this.owner.position.y, z: typeof z === 'number' ? z : this.owner.position.z };

    const distance = Utility.Distance2D(this.owner.position, plantPos as any);
    if(!hasTarget && distance > 1.5){
      const actionMoveToTarget = new GameState.ActionFactory.ActionMoveToPoint(undefined, this.groupId);
      actionMoveToTarget.setParameter(0, ActionParameterType.FLOAT, plantPos.x);
      actionMoveToTarget.setParameter(1, ActionParameterType.FLOAT, plantPos.y);
      actionMoveToTarget.setParameter(2, ActionParameterType.FLOAT, plantPos.z);
      actionMoveToTarget.setParameter(3, ActionParameterType.DWORD, this.owner.area?.id ?? 0);
      actionMoveToTarget.setParameter(4, ActionParameterType.DWORD, GameObjectConstant.OBJECT_INVALID);
      actionMoveToTarget.setParameter(5, ActionParameterType.INT, 1);
      actionMoveToTarget.setParameter(6, ActionParameterType.FLOAT, 1.0);
      actionMoveToTarget.setParameter(7, ActionParameterType.INT, 0);
      actionMoveToTarget.setParameter(8, ActionParameterType.FLOAT, 30.0);
      this.owner.actionQueue.addFront(actionMoveToTarget);
      return ActionStatus.IN_PROGRESS;
    }

    if(!this.bAnimQueued){
      this.bAnimQueued = true;
      if(hasTarget){
        this.owner.setFacingObject(this.target);
      }
      const action = new GameState.ActionFactory.ActionPlayAnimation();
      // K1 works on a door or placeable at chest height; TSL always kneels.
      const animation = hasTarget && GameState.GameKey !== GameEngineType.TSL
        ? ModuleCreatureAnimState.GET_MID
        : ModuleCreatureAnimState.SET_MINE;
      action.setParameter(0, ActionParameterType.INT, animation);
      action.setParameter(1, ActionParameterType.FLOAT, 1);
      action.setParameter(2, ActionParameterType.FLOAT, 2.0);
      action.setParameter(3, ActionParameterType.INT, 1);
      this.owner.actionQueue.addFront(action);
      // SetMine uses a shorter bar (~2s) vs Flag/Disarm 4500 ms
      if(this.owner === GameState.PartyManager.getCurrentPlayer()){
        GameState.GUITimingBarManager?.start?.(2.0, 'Set Mine', this.owner, 1);
      }
      return ActionStatus.IN_PROGRESS;
    }

    if(this.usedItem){
      stopBar();
      return ActionStatus.COMPLETE;
    }

    let planted = false;
    let shouldTrigger = false;
    let trapSubtype = -1;

    for(let i = 0, len = this.oItem.properties.length; i < len; i++){
      const property = this.oItem.properties[i];
      if(!property.is(ModuleItemProperty.Trap)){
        continue;
      }

      const check = resolveMineSetCheck(this.owner, property.subType | 0, hasTarget);
      reportMineCheck(this.owner, SkillCheckName.SET_MINE, check, hasTarget ? this.target : undefined);
      this.owner.playSoundSet(check.result === MineSkillResult.SUCCESS ? SSFType.LAY_MINE : SSFType.UNLOCK_FAIL);
      if(check.result === MineSkillResult.FAIL){
        stopBar();
        return ActionStatus.FAILED;
      }
      if(check.result === MineSkillResult.FAIL_TRIGGER){
        shouldTrigger = true;
      }

      trapSubtype = property.subType | 0;
      let plantedTrigger: GameObject | undefined;
      if(
        hasTarget &&
        (isDoor(this.target) ||
          isPlaceable(this.target))
      ){
        // TSL: a second mine on the same thing is used up, and the first one stays.
        const mined = GameState.GameKey === GameEngineType.TSL && !!this.target.trapFlag;
        if(!mined) this.target.addTrap(trapSubtype, this.owner, check.roll + check.skill);
        plantedTrigger = this.target;
        planted = true;
        if(!shouldTrigger && !mined){
          startMineFuse(this.target, this.owner, trapSubtype);
        }
      }else{
        // Free-ground: both games place the mine where the setter stands
        // (they walk to within reach of the chosen point first).
        const area = this.owner.area;
        plantedTrigger = GameObject.plantGroundTrap(
          area, trapSubtype, this.owner.position, this.owner, check.roll + check.skill
        );
        planted = !!plantedTrigger;
      }
      // In K1 a mine botched on the ground stays there without going off.
      const goesOff = hasTarget || GameState.GameKey === GameEngineType.TSL;
      if(shouldTrigger && goesOff && plantedTrigger){
        signalTrapTriggered(plantedTrigger, this.owner);
      }
      break;
    }

    if(!planted){
      stopBar();
      return ActionStatus.FAILED;
    }

    this.usedItem = true;
    if(!GameState.infiniteUses){
      takePlantedMine(this.mineInventory(), this.oItem);
    }

    stopBar();
    return ActionStatus.COMPLETE;
  }

  /** The planter's inventory: the shared party inventory for a party member. */
  private mineInventory(): MineInventory<Item> {
    const owner = this.owner as any;
    if(GameState.PartyManager?.party?.includes(owner)){
      return {
        items: GameState.InventoryManager.inventory,
        remove: (item) => {
          GameState.InventoryManager.removeItem(item, item.getStackSize() | 0);
          notifyModuleItemLost(item, owner);
        },
      };
    }
    return {
      items: owner?.inventory ?? [],
      remove: (item) => {
        owner?.removeItem?.(item, item.getStackSize() | 0);
        notifyModuleItemLost(item, owner);
      },
    };
  }

}
