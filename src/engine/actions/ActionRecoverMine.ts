import { GameState } from "@engine/runtime/GameState";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionType } from "@core/enums/actions/ActionType";
import { ModuleTriggerType } from "@core/enums/module/ModuleTriggerType";
import { ResourceLoader } from "@core/loaders/ResourceLoader";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { GFFObject } from "@core/resource/GFFObject";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { trapKitResRefFromRow } from "@engine/module/game-object/trapGroundGeometry";
import { Action } from "@engine/actions/Action";
import { acquireItem } from "@engine/actions/itemTransfer";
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

/**
 * ActionRecoverMine class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file ActionRecoverMine.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export class ActionRecoverMine extends Action {

  private animQueued = false;

  constructor( actionId: number = -1, groupId: number = -1 ){
    super(actionId, groupId);
    this.type = ActionType.ActionRecoverMine;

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
      // recover-mine action: door/placeable 0x274c, trigger 0x279d
      const isDoorOrPlaceable =
        isDoor(this.target) ||
        isPlaceable(this.target);
      const animId = isDoorOrPlaceable ? 0x274c : 0x279d;
      const playAnim = new GameState.ActionFactory.ActionPlayAnimation();
      playAnim.setParameter(0, ActionParameterType.INT, animId);
      playAnim.setParameter(1, ActionParameterType.FLOAT, 1.0);
      playAnim.setParameter(2, ActionParameterType.FLOAT, 4.5);
      playAnim.setParameter(3, ActionParameterType.INT, 1);
      this.owner.actionQueue.addFront(playAnim);
      if(this.owner === GameState.PartyManager.getCurrentPlayer()){
        GameState.GUITimingBarManager?.startMs?.(0x1194, 'Recover Mine', this.owner, 1);
      }
      return ActionStatus.IN_PROGRESS;
    }

    const stopBar = () => GameState.GUITimingBarManager?.stopFor?.(this.owner);

    const mine = isTrigger(this.target) ? this.target : undefined;
    const minedObject = isDoor(this.target) || isPlaceable(this.target) ? this.target : undefined;
    if(mine ? mine.type != ModuleTriggerType.TRAP : !minedObject?.trapFlag){
      stopBar();
      return ActionStatus.FAILED;
    }

    const check = resolveMineSkillCheck(this.owner, this.target, { recover: true });
    reportMineCheck(this.owner, SkillCheckName.RECOVER_MINE, check, this.target);
    if(check.result === MineSkillResult.FAIL_TRIGGER){
      signalTrapTriggered(this.target, this.owner);
      stopBar();
      return ActionStatus.FAILED;
    }
    if(check.result === MineSkillResult.FAIL){
      stopBar();
      return ActionStatus.FAILED;
    }

    // Only a mine on a door or placeable counts as disarmed; one on the ground is just gone.
    if(minedObject) signalTrapDisarm(minedObject, this.owner);

    // The recovered mine is the item template named by the trap's traps.2da
    // row (ResRef column); a party member puts it in the party inventory.
    const resRef = mine
      ? mine.trapResRef
      : trapKitResRefFromRow(GameState.SWRuleSet.traps[this.target.trapType]);
    if(resRef){
      const buffer = ResourceLoader.loadCachedResource(ResourceTypes['uti'], resRef);
      if(buffer){
        const item = new GameState.Module.Area.Item(new GFFObject(buffer));
        item.load();
        acquireItem(this.owner, item);
      }
    }

    mine?.shutDown();
    if(check.result !== MineSkillResult.OWNED) awardMineExperience(this.owner, check.dc);
    stopBar();
    return ActionStatus.COMPLETE;
  }

}
