import { GameEffect } from "@engine/effects/GameEffect";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { applyDarkMastery } from "@engine/effects/alignmentMastery";

/**
 * EffectPureEvilPowers class.
 *
 * Dark side mastery: held while a creature is fully dark. The bonuses it
 * brings are effects of their own that share its id. (A Consular's 50 extra
 * Force points are counted with the maximum, see CreatureStatsService.)
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file EffectPureEvilPowers.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EffectPureEvilPowers extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EfffectPureEvilPowers;
  }

  onApply(){
    if(this.applied)
      return;

    super.onApply();
    applyDarkMastery(this);
  }

}
