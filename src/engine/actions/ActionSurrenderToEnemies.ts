import { Action } from "@engine/actions/Action";
import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionType } from "@core/enums/actions/ActionType";
import { GameState } from "@engine/runtime/GameState";
import { isCreature } from "@engine/module/guards/isCreature";

/**
 * ActionSurrenderToEnemies class.
 *
 * surrender action → SurrenderToEnemies(0).
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file ActionSurrenderToEnemies.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class ActionSurrenderToEnemies extends Action {

  constructor( actionId: number = -1, groupId: number = -1 ){
    super(actionId, groupId);
    this.type = ActionType.ActionSurrenderToEnemies;

    //PARAMS
    // none
  }

  update(delta: number = 0): ActionStatus {
    if(!isCreature(this.owner)){
      return ActionStatus.FAILED;
    }

    // Only the controlled character refuses.
    if(this.owner === GameState.PartyManager.getCurrentPlayer()){
      return ActionStatus.FAILED;
    }

    this.owner.surrenderToEnemies(false);
    return ActionStatus.COMPLETE;
  }

}
