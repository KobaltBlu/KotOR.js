import { GameEffect } from "@engine/effects/GameEffect";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import type { Creature } from "@engine/module/creature/Creature";

import { isCreature } from "@engine/module/guards/isCreature";

/**
 * EffectLimitMovementSpeed — slow child sets run-limit flag (0x8E8).
 *
 * @file EffectLimitMovementSpeed.ts
 */
export class EffectLimitMovementSpeed extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectLimitMovementSpeed;
    // int[0] : unused / mode
  }

  onApply(){
    if(this.applied)
      return;
    if(isCreature(this.object) && this.object.plot) return this.refuse();
    super.onApply();
    if(isCreature(this.object)){
      (this.object as Creature).limitMovementSpeed = true;
    }
  }

  onRemove(){
    super.onRemove();
    if(isCreature(this.object)){
      const creature = this.object as Creature;
      const still = (creature.effects || []).some(
        e => e && e !== this && e.type === GameEffectType.EffectLimitMovementSpeed
      );
      if(!still) creature.limitMovementSpeed = false;
    }
  }
}
