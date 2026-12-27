import { GameEffect } from "@engine/effects/GameEffect";
import { GameEffectType } from "@core/enums/effects/GameEffectType";

/**
 * EffectForceSight — type 0x72 (NWScript EffectForceSight). On the leader it
 * holds the Force Sight view on (see VideoEffectManager.UpdateForLeader).
 *
 * @file EffectForceSight.ts
 */
export class EffectForceSight extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectForceSight;
  }

  onApply(){
    if(this.applied)
      return;
    super.onApply();
  }
}
