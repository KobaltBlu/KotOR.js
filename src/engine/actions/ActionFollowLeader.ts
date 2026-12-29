import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionType } from "@core/enums/actions/ActionType";
import { Action } from "@engine/actions/Action";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import type { Creature } from "@engine/module/creature/Creature";
import { isCreature } from "@engine/module/guards/isCreature";
import { canMoveByAIState } from "@engine/module/creature/aiState";
import { CreatureLocoState, setCreatureLocoState } from "@engine/pathfinding/creatureLoco";
import { guestLeaderOf } from "@engine/multiplayer/hero/followers";
import { isRemotelyPlayed } from "@engine/multiplayer/multiplayerRole";
import { trailSlotOf } from "@engine/pathfinding/followTrail";
import { stepPartyFollow } from "@engine/pathfinding/partyFollowStateMachine";
import { GameState } from "@engine/runtime/GameState";

/**
 * ActionFollowLeader class.
 * A companion's standing order to follow the party leader. Where it is along
 * the leader's trail belongs to its party slot, so it lasts longer than the
 * order.
 *
 * @file ActionFollowLeader.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class ActionFollowLeader extends Action {

  constructor( actionId: number = -1, groupId: number = -1 ){
    super(actionId, groupId);
    this.type = ActionType.ActionFollowLeader;

    //PARAMS
    // none
  }

  update(delta: number = 0): ActionStatus {
    if(!isCreature(this.owner)){
      return ActionStatus.FAILED;
    }
    const owner = this.owner;
    if(!canMoveByAIState(owner)){
      this.stand(owner);
      return ActionStatus.FAILED;
    }
    setCreatureLocoState(owner, CreatureLocoState.PartyFollow);

    if(GameState.Mode == EngineMode.DIALOG){
      owner.force = 0;
      owner.speed = 0;
      return ActionStatus.FAILED;
    }

    const guestLeader = guestLeaderOf(owner);
    const leader = guestLeader ?? GameState.PartyManager.party[0];
    if(GameState.SOLOMODE || isRemotelyPlayed(owner) || !leader || leader === owner){
      this.stand(owner);
      return ActionStatus.COMPLETE;
    }

    this.target = leader;
    stepPartyFollow(owner, leader, trailSlotOf(owner), delta);
    return ActionStatus.IN_PROGRESS;
  }

  private stand(owner: Creature){
    owner.force = 0;
    owner.speed = 0;
    owner.walk = false;
    owner.locomotionScale = 1;
    owner.moveDirOverride = undefined;
    owner.setComputedPath(undefined);
    owner.clearLocomotionAnimation?.();
  }

}
