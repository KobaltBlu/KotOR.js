import { GameEffect } from "@engine/effects/GameEffect";
import { canTakeAbilityChange, DecreaseImmunity, refusesDecrease } from "@engine/effects/refusal";
import { GameEffectType } from "@core/enums/effects/GameEffectType";

/**
 * EffectAbilityDecrease class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file EffectAbilityDecrease.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EffectAbilityDecrease extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectAbilityDecrease;

    //intList[0] : nAbility
    //intList[1] : nPenalty

  }

  onApply(){
    if(this.applied)
      return;
    if(!canTakeAbilityChange(this) || (this.getInt(1) || 0) < 1 || refusesDecrease(this, DecreaseImmunity.Ability)) return this.refuse();
      
    super.onApply();
  }

}
