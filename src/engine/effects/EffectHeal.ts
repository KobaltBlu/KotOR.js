import { GameEffect } from "@engine/effects/GameEffect";
import { sendFeedbackToBoth } from "@engine/combat/combatLog";
import { floatHealing } from "@engine/combat/floatingNumbers";
import { isCreature } from "@engine/module/guards/isCreature";
import { GameEffectType } from "@core/enums/effects/GameEffectType";

const FEEDBACK_HEALED = 0x97;

/**
 * EffectHeal class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file EffectHeal.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EffectHeal extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectHeal;
    
    //intList[0] : heal amount
    //intList[2] : 1 = leaves no line in the message log

  }

  onApply(){
    if(this.applied)
      return;
      
    super.onApply();
    
    // The fallen are past healing.
    const target = this.object;
    if(!isCreature(target) || target.getHP() <= 0) return;
    const healed = Math.min(this.getAmount(), target.getMaxHP() - target.getOwnHP());
    floatHealing(target, healed);
    target.addHP(healed);
    if(this.getInt(2) !== 1) sendFeedbackToBoth(target, this.creator, FEEDBACK_HEALED, [target, healed]);
  }

  getAmount(){
    return this.getInt(0);
  }

}

