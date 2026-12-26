import { GameEffect } from "@engine/effects/GameEffect";
import { DecreaseImmunity, isDecreaseImmune } from "@engine/effects/refusal";
import { GameEffectType } from "@core/enums/effects/GameEffectType";

/**
 * EffectDamageImmunityDecrease class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file EffectDamageImmunityDecrease.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EffectDamageImmunityDecrease extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectDamageImmunityDecrease;

  }

  onApply(){
    if(this.applied)
      return;
    if((this.getInt(1) || 0) < 0 || this.object?.plot || isDecreaseImmune(this, DecreaseImmunity.DamageImmunity)) return this.refuse();
      
    super.onApply();
  }

}
