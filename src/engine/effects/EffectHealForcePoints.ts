import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { sendFeedbackTo } from "@engine/combat/combatLog";
import { isCreature } from "@engine/module/guards/isCreature";
import { GameState } from "@engine/runtime/GameState";
import { GameEffect } from "@engine/effects/GameEffect";
import { GameEffectType } from "@core/enums/effects/GameEffectType";

const FEEDBACK_FORCE_RESTORED = 0xe4;
/** Marks a regeneration that restores Force points. */
const HEAL_FORCE_POINTS = 54;

/**
 * EffectHealForcePoints class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file EffectHealForcePoints.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EffectHealForcePoints extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectHealForcePoints;
    // Restores the points once; nothing of it stays on the creature.
    this.discardAfterApply = true;
    
    //intList[0] : heal amount
    //intList[1] : HEAL_FORCE_POINTS when an item's or power's regeneration gave it

  }

  onApply(){
    if(this.applied)
      return;
      
    super.onApply();

    if(!this.object) return;
    const target = this.object;
    const regenerated = this.getInt(1) === HEAL_FORCE_POINTS;
    const amount = regenerated && isCreature(target)
      ? Math.min(this.getAmount(), target.getMaxFP() - target.getFP())
      : this.getAmount();
    target.addFP(this.getAmount());
    if(regenerated || GameState.GameKey === GameEngineType.TSL){
      sendFeedbackTo(target, FEEDBACK_FORCE_RESTORED, [target, amount]);
    }
  }

  getAmount(){
    return this.getInt(0);
  }

}

