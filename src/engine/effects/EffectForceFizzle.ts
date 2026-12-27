import { GameEffect } from "@engine/effects/GameEffect";
import { GameEffectType } from "@core/enums/effects/GameEffectType";

import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { GameState } from "@engine/runtime/GameState";
import { isCreature } from "@engine/module/guards/isCreature";

/** visualeffects.2da: the sputter in the hand of a power that came to nothing. */
const FIZZLE_VFX = 4036;

/**
 * EffectForceFizzle class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file EffectForceFizzle.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EffectForceFizzle extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectForceFizzle;
    this.discardAfterApply = true;
  }

  onApply(){
    if(this.applied)
      return;
      
    super.onApply();

    if(this.object){
      const vfx = new GameState.GameEffectFactory.EffectVisualEffect();
      vfx.setCreator(this.object);
      vfx.setInt(0, FIZZLE_VFX);
      this.object.addEffect(vfx, GameEffectDurationType.INSTANT);
    }

    // GetWasForcePowerSuccessful — fizzle clears caster success flag
    const creator = this.getCreator?.() || this.creator;
    if(isCreature(creator)){
      const cd = (creator as any).combatData;
      if(cd){
        cd.lastForcePowerSuccess = false;
      }
    }
  }

}

