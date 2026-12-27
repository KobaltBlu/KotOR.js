import { GameEffect } from "@engine/effects/GameEffect";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";
import type { Creature } from "@engine/module/creature/Creature";

import { isCreature } from "@engine/module/guards/isCreature";

/**
 * EffectModifyNumAttacks — onApply.
 * Adds int[0] into combatRound.effectAttacks. K1 keeps that sum within 0 to 2;
 * TSL keeps all of it, and the round uses at most 2.
 *
 * @file EffectModifyNumAttacks.ts
 */
export class EffectModifyNumAttacks extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectModifyNumAttacks;
    // int[0] : nAttacks (create allows 0..5)
  }

  onApply(){
    if(this.applied)
      return;

    if(!isCreature(this.object)){
      return;
    }
    const creature = this.object as Creature;
    const round = creature.combatRound;
    if(!round) return;

    if(GameState.GameKey !== GameEngineType.TSL && round.effectAttacks > 2){
      return;
    }

    const amount = this.getInt(0) || 0;
    round.effectAttacks = clampAttacks(round.effectAttacks + amount);
    super.onApply();
  }

  onRemove(){
    super.onRemove();
    if(!isCreature(this.object)){
      return;
    }
    const creature = this.object as Creature;
    const round = creature.combatRound;
    if(!round) return;
    const amount = this.getInt(0) || 0;
    round.effectAttacks = clampAttacks(round.effectAttacks - amount);
  }
}

function clampAttacks(n: number): number {
  if(GameState.GameKey === GameEngineType.TSL) return n | 0;
  if(n < 0) return 0;
  if(n > 2) return 2;
  return n | 0;
}
