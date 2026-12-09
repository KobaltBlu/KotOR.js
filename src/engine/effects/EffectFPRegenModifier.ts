import { GameEffect } from "@engine/effects/GameEffect";
import { GameEffectType } from "@core/enums/effects/GameEffectType";

/**
 * EffectFPRegenModifier — type 0x70 (script command EffectFPRegenModifier).
 * int[0] = FP regen modifier amount.
 *
 * @file EffectFPRegenModifier.ts
 */
export class EffectFPRegenModifier extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectFPRegenModifier;
  }

  onApply(){
    if(this.applied) return;
    super.onApply();
  }
}
