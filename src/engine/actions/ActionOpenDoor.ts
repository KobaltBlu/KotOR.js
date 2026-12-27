import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionType } from "@core/enums/actions/ActionType";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { Action } from "@engine/actions/Action";
import { queueDoorPause } from "@engine/actions/doorPause";
import { isOwnerDown } from "@engine/actions/ownerDown";
import { queueMoveIntoUseRange } from "@engine/actions/useRange";
import { setOffMineByUse } from "@engine/actions/minedObject";

import { isCreature } from "@engine/module/guards/isCreature";
import { isDoor } from "@engine/module/guards/isDoor";

/**
 * ActionOpenDoor class.
 *
 * open-door action uses GetIsInUseRange / GetUseRange.
 *
 * @file ActionOpenDoor.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class ActionOpenDoor extends Action {

  constructor( actionId: number = -1, groupId: number = -1 ){
    super(actionId, groupId);
    this.type = ActionType.ActionOpenDoor;

    //PARAMS
    // 0 - dword: oTarget (door object id)
    // 1 - int: bRun (run into use range vs walk, default 1)
  }

  update(delta: number = 0): ActionStatus {

    if(isOwnerDown(this.owner)) return ActionStatus.FAILED;
    if(isCreature(this.owner)) this.owner.activityManager?.(2);

    this.target = this.getParameter<GameObject>(0);

    if(!isDoor(this.target)){
      return ActionStatus.FAILED;
    }

    if(this.target.isOpen()){
      return ActionStatus.COMPLETE;
    }

    if(isCreature(this.owner)){
      if(queueMoveIntoUseRange(this.owner, this.target, this.groupId)){
        return ActionStatus.IN_PROGRESS;
      }

      this.owner.setAnimationState(ModuleCreatureAnimState.IDLE);
      this.owner.force = 0;
      this.owner.speed = 0;
      if(setOffMineByUse(this.target, this.owner)){
        return ActionStatus.FAILED;
      }
      this.owner.setFacingObject(this.target);
      this.target.use(this.owner);
      if(!this.target.isOpen() && !this.target.alsoOpenState) return ActionStatus.FAILED;
      queueDoorPause(this.owner, this.groupId);
      return ActionStatus.COMPLETE;
    }

    // AssignCommand(oDoor, ActionOpenDoor(oDoor)) — open directly (parity with ActionCloseDoor)
    this.target.openDoor(this.owner);
    queueDoorPause(this.owner, this.groupId);
    return ActionStatus.COMPLETE;
  }

}
