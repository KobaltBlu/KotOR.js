import { GameEffect } from "@engine/effects/GameEffect";
import { DecreaseImmunity, refusesDecrease } from "@engine/effects/refusal";
import { isCreature } from "@engine/module/guards/isCreature";
import { GameEffectType } from "@core/enums/effects/GameEffectType";

/**
 * EffectAttackDecrease class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file EffectAttackDecrease.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EffectAttackDecrease extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectAttackDecrease;

    //intList[0] : nPenalty
    //intList[1] : nDamageType

  }

  onApply(){
    if(this.applied)
      return;
    if(isCreature(this.object) && ((this.getInt(0) || 0) < 1 || refusesDecrease(this, DecreaseImmunity.Attack))) return this.refuse();
      
    super.onApply();
  }

}
