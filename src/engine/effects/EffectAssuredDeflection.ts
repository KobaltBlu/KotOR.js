import { GameEffect } from "@engine/effects/GameEffect";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { isCreature } from "@engine/module/guards/isCreature";
import type { Creature } from "@engine/module/creature/Creature";

/**
 * EffectAssuredDeflection class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file EffectAssuredDeflection.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EffectAssuredDeflection extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectAssuredDeflection;

    // intList[0] : nReturnDamage
  }

  onApply(){
    if(this.applied)
      return;

    // Only creatures take it, and a second one does nothing.
    const creature = this.object as Creature;
    if(!isCreature(creature) || creature.effects?.some((e) => e !== this && e?.applied && e.type === this.type)){
      this.refuse();
      return;
    }

    super.onApply();
  }

}