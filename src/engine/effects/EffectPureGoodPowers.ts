import { GameEffect } from "@engine/effects/GameEffect";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { applyLightMastery } from "@engine/effects/alignmentMastery";

/**
 * EffectPureGoodPowers class.
 *
 * Light side mastery: held while a creature is fully light. The bonuses it
 * brings are effects of their own that share its id.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file EffectPureGoodPowers.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EffectPureGoodPowers extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectPureGoodPowers;
  }

  onApply(){
    if(this.applied)
      return;

    super.onApply();
    applyLightMastery(this);
  }

}
