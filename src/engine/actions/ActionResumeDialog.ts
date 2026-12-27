import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionType } from "@core/enums/actions/ActionType";
import { GameState } from "@engine/runtime/GameState";
import { Action } from "@engine/actions/Action";
import { isOwnerDown } from "@engine/actions/ownerDown";

/**
 * ActionResumeDialog class.
 *
 * resume-dialog action — clears pause; deferred
 * SendDialogEntry / SendDialogReplies flush happens in UpdateDialog
 * (CutsceneManager.update), not here.
 *
 * @file ActionResumeDialog.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class ActionResumeDialog extends Action {

  constructor( actionId: number = -1, groupId: number = -1 ){
    super(actionId, groupId);
    this.type = ActionType.ActionResumeDialog;
    // Cleared before it runs, it still lets the conversation go on: see
    // GameObjectActionService.clearAllActions.

    //PARAMS
    // none
  }

  update(delta: number = 0): ActionStatus {
    if(isOwnerDown(this.owner)) return ActionStatus.FAILED;
    GameState.CutsceneManager.resumeConversation(this.owner);
    return ActionStatus.COMPLETE;
  }

}
