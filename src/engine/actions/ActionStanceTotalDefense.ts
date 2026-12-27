import { END_ROUND_SCRIPT_INTERVAL_MS } from "@engine/combat/combatEngagement";
import { CombatMessage, setMemberCombatMessage } from "@engine/combat/combatMessages";
import { Action } from "@engine/actions/Action";
import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionType } from "@core/enums/actions/ActionType";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import type { GameObject } from "@engine/module/game-object/GameObject";

import { isCreature } from "@engine/module/guards/isCreature";
import { isGameObject } from "@engine/module/guards/isGameObject";
import { CreatureStance } from "@engine/enums/engine/CreatureStance";

/**
 * ActionStanceTotalDefense class.
 * TSL total-defense stance action — hold defensive stance ~1500ms.
 * RunActions case 0x44. ActivityManager(4) clears minor activities.
 *
 * PARAMS
 * 0 - dword: oTarget (target combatant object id)
 *
 * @file ActionStanceTotalDefense.ts
 */
export class ActionStanceTotalDefense extends Action {
  private elapsed = 0;
  private started = false;
  /** SubtractWorldTimes threshold 0x5dc ms. */
  private static readonly HOLD_SEC = 1.5;

  constructor( actionId: number = -1, groupId: number = -1 ){
    super(actionId, groupId);
    this.type = ActionType.ActionStanceTotalDefense;

    //PARAMS
    // 0 - dword: oTarget (target combatant object id)
  }

  update(delta: number = 0): ActionStatus {
    if(!isCreature(this.owner)){
      return ActionStatus.ERROR;
    }

    this.owner.endRoundScriptTimer = END_ROUND_SCRIPT_INTERVAL_MS;

    if(this.owner.isDead() || this.owner.getDeadTemp()){
      this.owner.clearCombatMode?.();
      return ActionStatus.ERROR;
    }

    this.target = this.getParameter<GameObject>(0);
    if(!isGameObject(this.target)){
      this.owner.clearCombatMode?.();
      return ActionStatus.ERROR;
    }

    setMemberCombatMessage(this.owner, CombatMessage.Engaged);

    const round = this.owner.combatRound;
    if(round?.roundPaused){
      return ActionStatus.IN_PROGRESS;
    }

    if(!this.started){
      this.started = true;
      this.elapsed = 0;
      this.owner.setAnimationState?.(ModuleCreatureAnimState.READY);
      this.owner.combatData?.setAttemptedAttackTargetIfInvalid?.(this.target);
      this.owner.setFacingLock?.(this.target);
      if(round && !round.roundStarted){
        round.startCombatRound(this.target, false, true, 0);
      }
      this.owner.stance = CreatureStance.TOTAL_DEFENSE;
      if(typeof this.owner.broadcastCombatStateToParty === 'function'){
        this.owner.broadcastCombatStateToParty();
      }
    }

    this.elapsed += delta;
    if(this.elapsed < ActionStanceTotalDefense.HOLD_SEC){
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
