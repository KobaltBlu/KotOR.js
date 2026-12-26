import { GameEffect } from "@engine/effects/GameEffect";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { applyBlood } from "@engine/effects/bloodEffect";
import { isCreature } from "@engine/module/guards/isCreature";
import { GameState } from "@engine/runtime/GameState";

/**
 * EffectTemporaryHitPoints class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file EffectTemporaryHitPoints.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EffectTemporaryHitPoints extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectTemporaryHitPoints;
  }

  onApply(){
    if(this.applied)
      return;
      
    super.onApply();

    if(isCreature(this.object)) this.object.temporaryHitPoints += this.getInt(0) | 0;
  }

  /** Takes back what is left of it. Someone kept up by nothing else dies. */
  onRemove(){
    super.onRemove();
    const creature = this.object;
    if(!this.applied || !isCreature(creature)) return;
    const wasDead = creature.isDead();
    creature.temporaryHitPoints = Math.max(0, creature.temporaryHitPoints - (this.getInt(0) | 0));
    if(wasDead || !creature.isDead()) return;
    applyBlood(creature);
    const death = new GameState.GameEffectFactory.EffectDeath();
    creature.addEffect(death.initialize(), GameEffectDurationType.INSTANT);
  }

}

