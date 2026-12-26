import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { GameEffect } from "@engine/effects/GameEffect";

/**
 * TSL: takes down the energy shield the target has up, with its absorption and look.
 *
 * @file EffectDestroyShields.ts
 */
export class EffectDestroyShields extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectDestroyShields;
    this.discardAfterApply = true;
  }

  onApply(){
    if(this.applied) return;
    super.onApply();
    for(const effect of [...(this.object?.effects ?? [])]){
      if(effect.type === GameEffectType.EffectForceShield) this.object.removeEffect(effect);
    }
  }
}
