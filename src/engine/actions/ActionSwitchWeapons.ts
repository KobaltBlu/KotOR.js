import { Action } from "@engine/actions/Action";
import { playPutAwaySound } from "@engine/items/putAwaySound";
import { takeFromSlot } from "@engine/items/takeFromSlot";
import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionType } from "@core/enums/actions/ActionType";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { ModuleCreatureArmorSlot } from "@core/enums/module/ModuleCreatureArmorSlot";
import { GameState } from "@engine/runtime/GameState";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";

import { isCreature } from "@engine/module/guards/isCreature";

/**
 * ActionSwitchWeapons class.
 * TSL switch-weapons action — swap RH/LH with RIGHTHAND2/LEFTHAND2.
 * RunActions case 0x47.
 *
 * @file ActionSwitchWeapons.ts
 */
export class ActionSwitchWeapons extends Action {

  constructor( actionId: number = -1, groupId: number = -1 ){
    super(actionId, groupId);
    this.type = ActionType.ActionSwitchWeapons;

    //PARAMS
    // none
  }

  /** Clear trailing queue actions; current head stays until process shifts it. */
  private clearTrailingActions(owner: Creature){
    const queue = owner.actionQueue;
    while(queue.length > 1){
      const removed = queue.pop() as Action | undefined;
      if(!removed) continue;
      removed.dispose();
    }
    owner.combatRound.clearActions();
  }

  update(_delta: number = 0): ActionStatus {
    if(!isCreature(this.owner)){
      return ActionStatus.ERROR;
    }

    // NWScript: does not work in dialogs
    if(GameState.Mode === EngineMode.DIALOG){
      return ActionStatus.ERROR;
    }

    if(this.owner.isDead() || this.owner.isDebilitated()){
      return ActionStatus.ERROR;
    }

    const right1 = this.owner.GetItemInSlot(ModuleCreatureArmorSlot.RIGHTHAND);
    const left1 = this.owner.GetItemInSlot(ModuleCreatureArmorSlot.LEFTHAND);
    const right2 = this.owner.GetItemInSlot(ModuleCreatureArmorSlot.RIGHTHAND2);
    const left2 = this.owner.GetItemInSlot(ModuleCreatureArmorSlot.LEFTHAND2);

    // ClearAllActions while current node is already off the list
    this.clearTrailingActions(this.owner);

    right1?.setPowered?.(false);
    left1?.setPowered?.(false);
    takeFromSlot(this.owner, ModuleCreatureArmorSlot.LEFTHAND2);
    takeFromSlot(this.owner, ModuleCreatureArmorSlot.RIGHTHAND2);
    takeFromSlot(this.owner, ModuleCreatureArmorSlot.LEFTHAND);
    takeFromSlot(this.owner, ModuleCreatureArmorSlot.RIGHTHAND);
    // Taking up the other set covers the sound; so does being on the move.
    if(!right2 && !left2 && !this.owner.playerControl?.active){
      playPutAwaySound(this.owner, left1);
      playPutAwaySound(this.owner, right1);
    }

    // equip order: RH2→RH, LH2→LH, old RH→RH2, old LH→LH2
    if(right2){
      void this.owner.equipItem(ModuleCreatureArmorSlot.RIGHTHAND, right2);
    }
    if(left2){
      void this.owner.equipItem(ModuleCreatureArmorSlot.LEFTHAND, left2);
    }
    if(right1){
      void this.owner.equipItem(ModuleCreatureArmorSlot.RIGHTHAND2, right1);
    }
    if(left1){
      void this.owner.equipItem(ModuleCreatureArmorSlot.LEFTHAND2, left1);
    }

    // The character the player controls goes back to the attack; others have their own plans.
    const attackTarget = this.owner.combatData?.lastAttemptedAttackTarget as GameObject | undefined;
    if(
      this.owner === GameState.PartyManager.getCurrentPlayer() &&
      this.owner.combatData?.combatState &&
      isCreature(attackTarget)
    ){
      this.owner.attackCreature?.(attackTarget, undefined);
    }

    return ActionStatus.COMPLETE;
  }

}
