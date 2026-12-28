import { GameState } from "@engine/runtime/GameState";
import { ModuleTriggerType } from "@core/enums";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionType } from "@core/enums/actions/ActionType";
import { SSFType } from "@core/enums/resource/SSFType";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { Action } from "@engine/actions/Action";
import { queueMoveIntoUseRange } from "@engine/actions/useRange";
import { SkillCheckName } from "@engine/enums/engine/SkillCheck";
import { isCreature } from "@engine/module/guards/isCreature";
import { isDoor } from "@engine/module/guards/isDoor";
import { isPlaceable } from "@engine/module/guards/isPlaceable";
import { isTrigger } from "@engine/module/guards/isTrigger";
import {
  awardMineExperience,
  isFixedMine,
  MineSkillResult,
  reportMineCheck,
  resolveMineSkillCheck,
  signalTrapDisarm,
  signalTrapTriggered,
} from "@engine/actions/mineSkill";

/** The one who bungled it says so. */
function remarkOnFailedDisarm(owner: Creature, result: MineSkillResult): void {
  if(result === MineSkillResult.FAIL || result === MineSkillResult.FAIL_TRIGGER){
    owner.playSoundSet(SSFType.UNLOCK_FAIL);
  }
}

/**
 * ActionDisarmMine class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file ActionDisarmMine.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export class ActionDisarmMine extends Action {

  private animQueued = false;

  constructor( actionId: number = -1, groupId: number = -1 ){
    super(actionId, groupId);
    this.type = ActionType.ActionDisarmMine;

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

    if(isFixedMine(this.target)){
      GameState.GUITimingBarManager?.stopFor?.(this.owner);
      return ActionStatus.FAILED;
    }

    if(queueMoveIntoUseRange(this.owner, this.target, this.groupId, { extraRange: 0.25 })){
      return ActionStatus.IN_PROGRESS;
    }

    if(!this.animQueued){
      this.animQueued = true;
      this.owner.setFacingObject(this.target);
      // disarm-mine action: door 0x2796, placeable 0x2797, trigger 0x2794
      const animId = isDoor(this.target) ? 0x2796 : (isPlaceable(this.target) ? 0x2797 : 0x2794);
      const playAnim = new GameState.ActionFactory.ActionPlayAnimation();
      playAnim.setParameter(0, ActionParameterType.INT, animId);
      playAnim.setParameter(1, ActionParameterType.FLOAT, 1.0);
      playAnim.setParameter(2, ActionParameterType.FLOAT, 4.5);
      playAnim.setParameter(3, ActionParameterType.INT, 1);
      this.owner.actionQueue.addFront(playAnim);
      if(this.owner === GameState.PartyManager.getCurrentPlayer()){
        GameState.GUITimingBarManager?.startMs?.(0x1194, 'Disarm Mine', this.owner, 1);
      }
      return ActionStatus.IN_PROGRESS;
    }

    const stopBar = () => GameState.GUITimingBarManager?.stopFor?.(this.owner);

    if(isTrigger(this.target)){
      if(this.target.type != ModuleTriggerType.TRAP){
        stopBar();
        return ActionStatus.FAILED;
      }

      const check = resolveMineSkillCheck(this.owner, this.target);
      reportMineCheck(this.owner, SkillCheckName.DISABLE_MINE, check, this.target);
      remarkOnFailedDisarm(this.owner, check.result);
      if(check.result === MineSkillResult.FAIL_TRIGGER){
        signalTrapTriggered(this.target, this.owner);
        stopBar();
        return ActionStatus.FAILED;
      }
      if(check.result === MineSkillResult.FAIL){
        stopBar();
        return ActionStatus.FAILED;
      }

      signalTrapDisarm(this.target, this.owner);
      this.target.shutDown();
      // Your own mine is no challenge, but still counts.
      awardMineExperience(this.owner, check.result === MineSkillResult.OWNED ? 0 : check.dc);
      stopBar();
      return ActionStatus.COMPLETE;
    }

    // Door / placeable trap
    const check = resolveMineSkillCheck(this.owner, this.target);
    reportMineCheck(this.owner, SkillCheckName.DISABLE_MINE, check, this.target);
    remarkOnFailedDisarm(this.owner, check.result);
    if(check.result === MineSkillResult.FAIL_TRIGGER){
      signalTrapTriggered(this.target, this.owner);
      stopBar();
      return ActionStatus.FAILED;
    }
    if(check.result === MineSkillResult.FAIL){
      stopBar();
      return ActionStatus.FAILED;
    }

    signalTrapDisarm(this.target, this.owner);
    awardMineExperience(this.owner, check.dc);
    stopBar();
    return ActionStatus.COMPLETE;
  }

}
