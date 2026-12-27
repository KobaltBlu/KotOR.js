import { logForceResisted } from "@engine/combat/combatLog";
import { GameEffect } from "@engine/effects/GameEffect";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { GameState } from "@engine/runtime/GameState";

import { isCreature } from "@engine/module/guards/isCreature";
import { isGameObject } from "@engine/module/guards/isGameObject";

/**
 * EffectForceResisted — onApply.
 * Spawns temporary VFX 0xFC5 on the target and status-summary
 * "<CUSTOM0> Force Resisted!" (TLK 38598). Scripts also call
 * DisplayFeedBackText for the short Resisted/Immune/Saved floaty.
 *
 * @file EffectForceResisted.ts
 */
export class EffectForceResisted extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectForceResisted;
    // objectList[0] : oTarget 
    this.discardAfterApply = true;
  }

  onApply(){
    if(this.applied)
      return;

    super.onApply();

    if(!isGameObject(this.object)){
      return;
    }

    try{
      const vfx = new GameState.GameEffectFactory.EffectVisualEffect();
      vfx.setCreator(this.object);
      vfx.setInt(0, 0xFC5);
      // The flash faces whoever used the power.
      vfx.setObject(0, this.getObject(0));
      this.object.addEffect(vfx, GameEffectDurationType.INSTANT);
    }catch(_e){
      // VFX table may not have 0xFC5 in all contexts
    }

    // The resisting creature throws up a Force block.
    if(isCreature(this.object) && !this.object.isDead()){
      (this.object as any).setAnimationState?.(ModuleCreatureAnimState.FBLOCK);
    }

    logForceResisted(this.getObject(0) || this.object, this.getCreator?.() || this.creator);

    // GetWasForcePowerSuccessful — clear on caster (effect creator)
    const creator = this.getCreator?.() || this.creator;
    if(isCreature(creator)){
      const cd = (creator as any).combatData;
      if(cd){
        cd.lastForcePowerSuccess = false;
      }
    }
  }
}
