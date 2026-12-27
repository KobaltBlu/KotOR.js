import { GameEffect } from "@engine/effects/GameEffect";
import { isCreature } from "@engine/module/guards/isCreature";
import { GameState } from "@engine/runtime/GameState";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { clearConfusion } from "@engine/menu/confusionPowers";

/**
 * EffectFactionModifier: whoever has it fights for another faction until it
 * ends (the TSL Confusion powers).
 *
 * @file EffectFactionModifier.ts
 */
export class EffectFactionModifier extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectFactionModifier;
    //intList[0] : the side to join
    //intList[1] : the side it came from
  }

  onApply(){
    if(this.applied) return;
    const target = this.object;
    if(!target) return;

    // A save already has the target on its new side.
    if(!target.effects?.includes(this)){
      const side = this.getInt(0) | 0;
      if(side < 1 || !GameState.FactionManager.factions.get(side)) return this.refuse();
      if(isCreature(target) && target.getIsPC()) return this.refuse();
      this.setInt(1, target.faction?.id ?? target.factionId);
      GameState.FactionManager.moveToFaction(target, side);
    }
    super.onApply();
    target.changedSides = true;
  }

  onRemove(){
    super.onRemove();
    const target = this.object;
    clearConfusion(this.getSpellId());
    if(!target || !this.applied) return;
    target.changedSides = false;
    GameState.FactionManager.moveToFaction(target, this.getInt(1) | 0);
  }
}
