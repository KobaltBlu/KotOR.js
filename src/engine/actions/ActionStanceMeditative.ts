import { Action } from "@engine/actions/Action";
import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionType } from "@core/enums/actions/ActionType";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import { isCreature } from "@engine/module/guards/isCreature";
import { CreatureStance } from "@engine/enums/engine/CreatureStance";

/**
 * ActionStanceMeditative class.
 * TSL meditative stance: clears combat modes, holds the meditative stance for a
 * moment, then drops it. The creature counts as meditating while it holds.
 * Leaving the queue early drops the stance too.
 *
 * @file ActionStanceMeditative.ts
 */
export class ActionStanceMeditative extends Action {
  private phase: 'enter' | 'hold' = 'enter';
  private holdTimer = 0;

  constructor( actionId: number = -1, groupId: number = -1 ){
    super(actionId, groupId);
    this.type = ActionType.ActionStanceMeditative;

    //PARAMS
    // none
  }

  update(delta: number = 0): ActionStatus {
    if(!isCreature(this.owner)){
      return ActionStatus.ERROR;
    }

    if(this.owner.isDead?.() || this.owner.isDebilitated?.()){
      return ActionStatus.ERROR;
    }

    if(this.phase === 'enter'){
      this.owner.clearCombatMode?.();
      this.owner.stance = CreatureStance.MEDITATIVE;
      this.owner.setAnimationState?.(ModuleCreatureAnimState.PAUSE);
      this.phase = 'hold';
      this.holdTimer = 0;
      return ActionStatus.IN_PROGRESS;
    }

    // Hold for a couple of frames, then drop the stance.
    this.holdTimer += delta;
    if(this.holdTimer < 0.05){
      return ActionStatus.IN_PROGRESS;
    }

    this.owner.stance = CreatureStance.NONE;
    return ActionStatus.COMPLETE;
  }

  dispose(){
    super.dispose();
    if(isCreature(this.owner)) this.owner.stance = CreatureStance.NONE;
  }

}
