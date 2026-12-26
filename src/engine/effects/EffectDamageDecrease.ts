import { GameEffect } from "@engine/effects/GameEffect";
import { DecreaseImmunity, isDecreaseImmune } from "@engine/effects/refusal";
import { GameEffectType } from "@core/enums/effects/GameEffectType";

/**
 * EffectDamageDecrease class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file EffectDamageDecrease.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EffectDamageDecrease extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectDamageDecrease;

    //intList[0] : nPenalty
    //intList[1] : DamageType
    //intList[2] : racialtypes.2da rowcount

  }

  onApply(){
    if(this.applied)
      return;
    if(isDecreaseImmune(this, DecreaseImmunity.Damage)) return this.refuse();
      
    super.onApply();
  }

}
