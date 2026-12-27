import { GameEffect } from "@engine/effects/GameEffect";
import { isCreature } from "@engine/module/guards/isCreature";
import { DecreaseImmunity, refusesDecrease } from "@engine/effects/refusal";
import { GameEffectType } from "@core/enums/effects/GameEffectType";

/**
 * EffectMovementSpeedDecrease — NWScript nPercentChange 1–99.
 * 100 or more is refused; a negative one speeds the target up.
 *
 * @file EffectMovementSpeedDecrease.ts
 */
export class EffectMovementSpeedDecrease extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectMovementSpeedDecrease;
    // intList[0] : percent reduction (below 100)
  }

  onApply(){
    if(this.applied)
      return;
    if(isCreature(this.object) && ((this.getInt(0) | 0) >= 100 || refusesDecrease(this, DecreaseImmunity.MovementSpeed))) return this.refuse();

    super.onApply();

    if(!this.object) return;
    if(isCreature(this.object)) this.object.multiplyMovementRate(1 - (this.getInt(0) | 0) / 100);
  }

  onRemove(){
    super.onRemove();
    if(!this.object) return;
    if(isCreature(this.object)) this.object.rebuildMovementRate(this.id);
  }
}

