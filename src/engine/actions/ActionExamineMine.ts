import { GameState } from "@engine/runtime/GameState";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionType } from "@core/enums/actions/ActionType";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { Action } from "@engine/actions/Action";
import { reportMineCheck, resolveMineSkillCheck } from "@engine/actions/mineSkill";
import { queueMoveIntoUseRange } from "@engine/actions/useRange";
import { SkillCheckName } from "@engine/enums/engine/SkillCheck";

import { isCreature } from "@engine/module/guards/isCreature";
import { isTrigger } from "@engine/module/guards/isTrigger";

/**
 * ActionExamineMine class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file ActionExamineMine.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export class ActionExamineMine extends Action {

  private animQueued = false;

  constructor( actionId: number = -1, groupId: number = -1 ){
    super(actionId, groupId);
    this.type = ActionType.ActionExamineMine;

    //PARAMS
    // 0 - dword: oTarget (trap trigger, door, or placeable object id)
  }

  update(delta?: number): ActionStatus {

    this.target = this.getParameter<GameObject>(0);
    if(!this.target){
      GameState.GUITimingBarManager?.stopFor?.(this.owner);
      return ActionStatus.FAILED;
    }

    if(!isCreature(this.owner)){
      GameState.GUITimingBarManager?.stopFor?.(this.owner);
      return ActionStatus.FAILED;
    }

    if(queueMoveIntoUseRange(this.owner, this.target, this.groupId, { extraRange: 0.0 })){
      return ActionStatus.IN_PROGRESS;
    }

    if(!this.animQueued){
      this.animQueued = true;
      this.owner.setFacingObject(this.target);
      const playAnim = new GameState.ActionFactory.ActionPlayAnimation();
      playAnim.setParameter(0, ActionParameterType.INT, isTrigger(this.target) ? ModuleCreatureAnimState.GET_LOW : ModuleCreatureAnimState.GET_MID);
      playAnim.setParameter(1, ActionParameterType.FLOAT, 1.0);
      playAnim.setParameter(2, ActionParameterType.FLOAT, 4.5);
      playAnim.setParameter(3, ActionParameterType.INT, 1);
      this.owner.actionQueue.addFront(playAnim);
      if(this.owner === GameState.PartyManager.getCurrentPlayer()){
        GameState.GUITimingBarManager?.startMs?.(0x1194, 'Examine Mine', this.owner, 4);
      }
      return ActionStatus.IN_PROGRESS;
    }

    const check = resolveMineSkillCheck(this.owner, this.target, { examine: true });
    reportMineCheck(this.owner, SkillCheckName.EXAMINE_MINE, check);
    GameState.GUITimingBarManager?.stopFor?.(this.owner);
    return ActionStatus.COMPLETE;
  }

}
