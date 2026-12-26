import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { isCreature } from "@engine/module/guards/isCreature";
import { GameState } from "@engine/runtime/GameState";
import { GameEffect } from "@engine/effects/GameEffect";

/**
 * EffectRegenerate class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file EffectRegenerate.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EffectRegenerate extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectRegenerate;

    //intList[0] : nAmount
    //intList[1] : interval in milliseconds
    //intList[2] : nLastDayApplied
    //intList[3] : nLastTimeApplied
    //intList[4] : nItemPropsDef index

  }

  onApply(){
    if(this.applied)
      return;
      
    super.onApply();

    this.setInt(2, GameState.module.timeManager.pauseDay);
    this.setInt(3, GameState.module.timeManager.pauseTime);
  }

  /** The fallen and those with nothing to regain get no beat. */
  private isNeeded(): boolean {
    const target = this.object;
    if(!target || target.getHP() <= 0) return false;
    if(this.getInt(4) === 54) return isCreature(target) && target.getFP() < target.getMaxFP();
    return (isCreature(target) ? target.getOwnHP() : target.getHP()) < target.getMaxHP();
  }

  update(delta = 0){
    super.update(delta);
    if(!this.isNeeded()) return;

    const milliseconds_elapsed = GameState.module.timeManager.getMilisecondsElapsed(this.getInt(2), this.getInt(3));
    if(milliseconds_elapsed >= this.getInt(1)){

      //tick regen
      if(this.getInt(4) == 54){
        //apply force heal
        const eHealFP = new GameState.GameEffectFactory.EffectHealForcePoints();
        eHealFP.setCreator(this.getCreator());
        eHealFP.setSpellId(this.getSpellId());
        eHealFP.setSubTypeUnMasked(this.getSubTypeUnMasked());
        eHealFP.setDurationType(GameEffectDurationType.INSTANT);
        eHealFP.setDuration(0);
        eHealFP.setExpireDay(0);
        eHealFP.setExpireTime(0);
        eHealFP.setInt(0, this.getInt(0));
        eHealFP.setInt(1, this.getInt(4));
        eHealFP.initialize();
        this.object.addEffect(eHealFP);
        eHealFP.setSkipOnLoad(true);
      }else{
        //apply heal
        const eHeal = new GameState.GameEffectFactory.EffectHeal();
        eHeal.setCreator(this.getCreator());
        eHeal.setSpellId(this.getSpellId());
        eHeal.setSubTypeUnMasked(this.getSubTypeUnMasked());
        eHeal.setDurationType(GameEffectDurationType.INSTANT);
        eHeal.setDuration(0);
        eHeal.setExpireDay(0);
        eHeal.setExpireTime(0);
        eHeal.setInt(0, this.getInt(0));
        // TSL doesn't log every beat of a regeneration.
        if(GameState.GameKey === GameEngineType.TSL) eHeal.setInt(2, 1);
        eHeal.initialize();
        this.object.addEffect(eHeal);
        eHeal.setSkipOnLoad(true);
      }

      this.setInt(2, GameState.module.timeManager.pauseDay);
      this.setInt(3, GameState.module.timeManager.pauseTime);
    }
    
  }

}

