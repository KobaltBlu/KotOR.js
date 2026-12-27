import { GameEffect } from "@engine/effects/GameEffect";
import { resetAIStateMask } from "@engine/module/creature/aiState";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import type { Creature } from "@engine/module/creature/Creature";

import { isCreature } from "@engine/module/guards/isCreature";

/**
 * EffectResurrection — onApply.
 * Only the player character and creatures that may be raised get up.
 * Fallen: HP to 1, or in TSL to int[0] % of max HP when > 0; the living keep theirs.
 * Then clear actions, strip HitPointChangeWhenDying (temp), refresh anim.
 * Recompute ambient → PAUSE (10000), never GET_UP_DEAD.
 * Instant apply returns 1 (freed — not kept on EffectList).
 *
 * @file EffectResurrection.ts
 */
export class EffectResurrection extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectResurrection;
  }

  onApply(){
    if(this.applied)
      return;
    super.onApply();

    if(!isCreature(this.object)){
      return;
    }
    const creature = this.object as Creature;
    if(!creature.isRaisable && !creature.isPC){
      this.refuse();
      return;
    }
    resetAIStateMask(creature);

    if(creature.getHP() < 1){
      const pct = this.getInt(0) || 0;
      creature.setHP(pct > 0 ? Math.max(1, Math.trunc(creature.getMaxHP() * pct / 100)) : 1);
    }

    creature.setCommadable?.(1);
    creature.clearAllActions?.(true);
    // restores listening / ambient anim authority; clear our death pipeline flags
    // and any KeepCorpse shell so AIUpdate (excited timer, movement) runs again.
    creature.deathStarted = false;
    creature.deathAnimationPlayed = false;
    creature.getUpAnimationPlayed = false;
    creature.clearCorpseDestroyState?.();

    // Strip temporary HitPointChangeWhenDying (subtype dur TEMPORARY == 1)
    const effects = creature.effects ? creature.effects.slice() : [];
    for(let i = 0; i < effects.length; i++){
      const e = effects[i];
      if(!e) continue;
      if(
        e.type === GameEffectType.EffectHitPointChangeWhenDying &&
        e.getDurationType() === 1
      ){
        creature.removeEffect(e);
      }
    }

    // Recompute ambient → SetAnimation(10000) → PAUSE.
    // Do not force GET_UP_DEAD (scripts often rez living party before cutscenes).
    if(!creature.isDead()){
      creature.setAnimationState(ModuleCreatureAnimState.PAUSE);
    }
  }
}
