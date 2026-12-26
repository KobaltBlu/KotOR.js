import { GameEffect } from "@engine/effects/GameEffect";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";
import { GameEffectType } from "@core/enums/effects/GameEffectType";

/**
 * EffectMissChance class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file EffectMissChance.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EffectMissChance extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectMissChance;
  }

  onApply(){
    if(this.applied)
      return;
    if(GameState.GameKey === GameEngineType.TSL && ((this.getInt(0) || 0) < 1 || (this.getInt(0) || 0) > 100)) return this.refuse();
      
    super.onApply();
  }

}

