import { GameEffect } from "@engine/effects/GameEffect";
import { DecreaseImmunity, refusesDecrease } from "@engine/effects/refusal";
import { isCreature } from "@engine/module/guards/isCreature";
import { GameEffectType } from "@core/enums/effects/GameEffectType";

/**
 * EffectSkillDecrease class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file EffectSkillDecrease.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EffectSkillDecrease extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectSkillDecrease;
    
    //intList[0] : skill id
    //intList[1] : amount
    //intList[2] : racialtypes.2da rowcount
    
  }

  onApply(){
    if(this.applied)
      return;
    if(!isCreature(this.object) || (this.getInt(1) || 0) < 0 || refusesDecrease(this, DecreaseImmunity.Skill)) return this.refuse();
      
    super.onApply();
  }

}

