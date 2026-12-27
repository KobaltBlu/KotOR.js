import { GameState } from "@engine/runtime/GameState";
import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionType } from "@core/enums/actions/ActionType";
import type { NWScriptInstance } from "@engine/nwscript/NWScriptInstance";
import { Action } from "@engine/actions/Action";
import { isOwnerDown } from "@engine/actions/ownerDown";

/**
 * ActionDoCommand class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file ActionDoCommand.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class ActionDoCommand extends Action {

  constructor( actionId: number = -1, groupId: number = -1 ){
    super(actionId, groupId);
    this.type = ActionType.ActionDoCommand;

    //PARAMS
    // 0 - script_situation: scriptSituation (NWScriptInstance execution context)

  }

  update(delta: number = 0): ActionStatus {
    if(isOwnerDown(this.owner)) return ActionStatus.FAILED;
    const script = this.getParameter<NWScriptInstance>(0);
    if(!script){
      console.error('ActionDoCommand: Not an instanceof NWScriptInstance');
      return ActionStatus.FAILED;
    }
    
    script.setCaller(this.owner);
    script.seekTo(script.offset);
    script.runScript();
    return ActionStatus.COMPLETE;
  }

}
