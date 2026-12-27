import { GameEffect } from "@engine/effects/GameEffect";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { isCreature } from "@engine/module/guards/isCreature";

/**
 * EffectTemporaryForce class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file EffectTemporaryForce.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EffectTemporaryForce extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectTemporaryForce;
  }

  onApply(){
    if(this.applied)
      return;
      
    super.onApply();
    
    if(isCreature(this.object)) this.object.temporaryForce = (this.object.temporaryForce || 0) + (this.getInt(0) | 0);
  }

  /** Can leave less than nothing when the Force points it lent were already spent. */
  onRemove(){
    super.onRemove();
    if(this.applied && isCreature(this.object)) this.object.temporaryForce -= this.getInt(0) | 0;
  }

}

