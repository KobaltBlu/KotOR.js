import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionType } from "@core/enums/actions/ActionType";
import { Action } from "@engine/actions/Action";
import { endStealthToSpeak } from "@engine/actions/endStealthToSpeak";

/**
 * ActionSpeakStrRef class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file ActionSpeakStrRef.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class ActionSpeakStrRef extends Action {

  constructor( actionId: number = -1, groupId: number = -1 ){
    super(actionId, groupId);
    this.type = ActionType.ActionSpeakStrRef;

    //PARAMS
    // 0 - int: nStrRef (talk string reference index from dialog.tlk)
    // 1 - int: nTalkVolume (TalkVolume enum)
    
  }

  update(delta: number = 0): ActionStatus {
    if(!this.owner){
      return ActionStatus.FAILED;
    }

    // A line given by number reaches no listeners in either game, and neither
    // game puts it on screen. All it does is end stealth.
    endStealthToSpeak(this.owner);
    return ActionStatus.COMPLETE;
  }

}
