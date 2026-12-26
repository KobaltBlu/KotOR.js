import { GameEffect } from "@engine/effects/GameEffect";
import { DecreaseImmunity, refusesDecrease } from "@engine/effects/refusal";
import { isCreature } from "@engine/module/guards/isCreature";
import { GameEffectType } from "@core/enums/effects/GameEffectType";

/**
 * EffectForceResistanceDecrease class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file EffectForceResistanceDecrease.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EffectForceResistanceDecrease extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectForceResistanceDecrease;
    
    //intList[0] : nAmount
    
  }

  onApply(){
    if(this.applied)
      return;
    if(isCreature(this.object) && ((this.getInt(0) || 0) < 0 || refusesDecrease(this, DecreaseImmunity.ForceResistance))) return this.refuse();
      
    super.onApply();
  }

}

