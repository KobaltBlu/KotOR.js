import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionType } from "@core/enums/actions/ActionType";
import type { Item } from "@engine/module/Item";
import { Action } from "@engine/actions/Action";
import { playPutAwaySound } from "@engine/items/putAwaySound";
import { isCreature } from "@engine/module/guards/isCreature";

/**
 * ActionUnequipItem class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file ActionUnequipItem.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class ActionUnequipItem extends Action {

  constructor(actionId: number = -1,  groupId: number = -1 ){
    super(actionId, groupId);
    this.type = ActionType.ActionUnequipItem;

    //PARAMS
    // 0 - dword: oItem (item object id)
    // 1 - dword: oTargetAreaOrInventory (destination container or 0x7f000000 for ground)
    // 2 - int: bInstant / bForce (1 = instant unequip, 0 = standard)
  }

  update(delta?: number): ActionStatus {

    if(!isCreature(this.owner)){
      return ActionStatus.FAILED;
    }

    const item = this.getParameter<Item>(0);

    if(item?.poweredDesired){
      item.setPowered?.(false, !this.getParameter<number>(2));
    }

    const inHand = !!item && (this.owner.equipment?.RIGHTHAND === item || this.owner.equipment?.LEFTHAND === item);
    if(!item || !this.owner.unequipItem(item)){
      return ActionStatus.FAILED;
    }
    if(!this.getParameter<number>(2)) playPutAwaySound(this.owner, item);
    if(inHand && !this.getParameter<number>(2)) this.owner.playDrawAnimation();

    return ActionStatus.COMPLETE;
  }

}