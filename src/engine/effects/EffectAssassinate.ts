import { DamageType } from "@core/enums/combat/DamageType";
import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { EffectDamage } from "@engine/effects/EffectDamage";
import { GameEffect } from "@engine/effects/GameEffect";
import { isCreature } from "@engine/module/guards/isCreature";

/** Part of the target's remaining vitality each rank takes. */
const RANK_DIVISOR = [0, 4, 3, 2];

/**
 * TSL: takes a quarter, a third or half of the vitality the target has left.
 * Nothing protects against it but being a plot character.
 *
 * int[0] : rank, 1 to 3
 *
 * @file EffectAssassinate.ts
 */
export class EffectAssassinate extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectAssassinate;
    this.discardAfterApply = true;
  }

  onApply(){
    if(this.applied) return;
    super.onApply();
    if(!isCreature(this.object)) return;
    const divisor = RANK_DIVISOR[this.getInt(0)];
    const amount = divisor ? Math.trunc(this.object.getHP() / divisor) : 0;
    if(amount <= 0) return;
    const damage = new EffectDamage();
    damage.setCreator(this.getCreator());
    damage.setUnmitigated(DamageType.ACID, amount);
    this.object.addEffect(damage, GameEffectDurationType.INSTANT);
  }
}
