import { applyBlood } from "@engine/effects/bloodEffect";
import { GameEffect } from "@engine/effects/GameEffect";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { GameState } from "@engine/runtime/GameState";
import type { Creature } from "@engine/module/creature/Creature";

import { isCreature } from "@engine/module/guards/isCreature";

/**
 * EffectHitPointChangeWhenDying — OnApply / OnRemove.
 *
 * Instant + float0 ≥ 0.1 → temporary lasting 6 / float0 seconds; an instant loss does nothing.
 * On expiry: ±1 HP; negative also applies blood VFX (BLOODCOLR).
 * K1 `GetPlayerIsDying` is stubbed to always-false, so the engine does **not**
 * re-chain this effect (scripts may re-apply via OnPlayerDying).
 *
 * @file EffectHitPointChangeWhenDying.ts
 */
export class EffectHitPointChangeWhenDying extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectHitPointChangeWhenDying;
    // floatList[0] : HP change rate (per 6s window)
  }

  onApply(){
    if(this.applied)
      return;

    if(!isCreature(this.object)){
      return;
    }
    const creature = this.object as Creature;
    // PC only (creature_stats->is_pc)
    if(!creature.isPC){
      return;
    }

    const rate = this.getFloat(0);
    if(!rate){
      return;
    }

    // Instant apply with rate ≥ 0.1: become temporary 6/rate
    if(this.getDurationType() === GameEffectDurationType.INSTANT){
      if(rate < 0.1){
        return;
      }
      const period = 6.0 / rate;
      this.setDurationType(GameEffectDurationType.TEMPORARY);
      this.setDuration(period);
      const future = GameState.module.timeManager.getFutureTimeFromSeconds(period);
      this.setExpireDay(future.pauseDay);
      this.setExpireTime(future.pauseTime);
    }

    // Pass AL — OnPlayerDying module context (GetLastPlayerDying)
    GameState.module?.notifyPlayerDying?.(creature);

    super.onApply();
  }

  onRemove(){
    super.onRemove();
    if(!isCreature(this.object)){
      return;
    }
    const creature = this.object as Creature;
    if(!creature.isPC){
      return;
    }

    const rate = this.getFloat(0);
    if(rate > 0){
      creature.addHP(1);
    }else if(rate < 0){
      creature.addHP(-1);
      applyBlood(creature, this.getCreator());
    }

    // K1 GetPlayerIsDying always 0 → no reapply. Death if already dead.
    if(creature.isDead() || creature.deathStarted){
      const death = new GameState.GameEffectFactory.EffectDeath();
      death.setCreator(this.getCreator());
      death.setInt(0, 0);
      death.setInt(1, 1);
      creature.addEffect(death, GameEffectDurationType.INSTANT);
    }
  }
}
