import { GameEffect } from "@engine/effects/GameEffect";
import { DecreaseImmunity, refusesDecrease } from "@engine/effects/refusal";
import { isCreature } from "@engine/module/guards/isCreature";
import { GameEffectType } from "@core/enums/effects/GameEffectType";

/**
 * EffectACDecrease class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file EffectACDecrease.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EffectACDecrease extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectACDecrease;

    //intList[0] : Modify Type
    //intList[1] : Amount
    //intList[2] : racialtypes.2da rowcount
    //intList[5] : Damage Type

  }

  onApply(){
    if(this.applied)
      return;
    if(isCreature(this.object) && ((this.getInt(1) || 0) < 1 || refusesDecrease(this, DecreaseImmunity.Defense))) return this.refuse();
      
    super.onApply();
  }

}
