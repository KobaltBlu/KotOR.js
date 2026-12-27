import { GameEffect } from "@engine/effects/GameEffect";
import { isCreature } from "@engine/module/guards/isCreature";
import { GameState } from "@engine/runtime/GameState";
import { GameEffectType } from "@core/enums/effects/GameEffectType";

/** Set by the confusion powers so only one of each runs at a time. */
const ACTIVE_FLAGS: Readonly<Record<number, string>> = {
  184: '000_Beast_Conf_Active',
  200: '000_Human_Conf_Active',
  269: '000_Droid_Conf_Active',
};

/**
 * EffectFactionModifier — type 0x73 (script command EffectFactionModifier).
 * int[0] = faction modifier value.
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
    const flag = ACTIVE_FLAGS[this.getSpellId()];
    if(flag) GameState.GlobalVariableManager.SetGlobalNumber(flag, 0);
    if(!target || !this.applied) return;
    target.changedSides = false;
    GameState.FactionManager.moveToFaction(target, this.getInt(1) | 0);
  }
}
