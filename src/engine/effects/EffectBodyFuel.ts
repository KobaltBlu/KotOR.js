import { GameEffect } from "@engine/effects/GameEffect";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import type { Creature } from "@engine/module/creature/Creature";
import { isCreature } from "@engine/module/guards/isCreature";

/**
 * EffectBodyFuel — onApply / onRemove.
 * Sets bodyFuel flag. While active:
 * - Force menu enable uses HP as resource (GetSelf/HostileForcePowers)
 * - end combat round refills temporaryForce to max FP
 *
 * @file EffectBodyFuel.ts
 */
export class EffectBodyFuel extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectBodyFuel;
  }

  onApply(){
    if(this.applied) return;
    if(!isCreature(this.object)){
      return;
    }
    super.onApply();
    (this.object as Creature).bodyFuel = true;
  }

  onRemove(){
    super.onRemove();
    if(!isCreature(this.object)) return;
    const creature = this.object as Creature;
    const still = (creature.effects || []).some(
      (e) => e !== this && e?.type === GameEffectType.EffectBodyFuel
    );
    if(!still) creature.bodyFuel = false;
  }
}
