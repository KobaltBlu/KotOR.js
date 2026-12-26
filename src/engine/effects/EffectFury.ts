import { GameEffect } from "@engine/effects/GameEffect";
import { isCreature } from "@engine/module/guards/isCreature";
import { GameEffectType } from "@core/enums/effects/GameEffectType";

/**
 * EffectFury — type 0x6F (script command EffectFury).
 * While it lasts, every kill adds one to the creature's damage.
 *
 * @file EffectFury.ts
 */
export class EffectFury extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectFury;
  }

  onApply(){
    if(this.applied) return;
    super.onApply();
    if(isCreature(this.object)) this.object.furyKills = 0;
  }

  onRemove(){
    super.onRemove();
    const creature = this.object;
    if(!isCreature(creature)) return;
    const another = creature.effects.some((effect) => effect !== this && effect.type === GameEffectType.EffectFury);
    if(!another) creature.furyKills = undefined;
  }
}
