import { GameEffect } from "@engine/effects/GameEffect";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { clearConfusion } from "@engine/menu/confusionPowers";
import { isCreature } from "@engine/module/guards/isCreature";
import { isDoor } from "@engine/module/guards/isDoor";
import { isPlaceable } from "@engine/module/guards/isPlaceable";
import { GameState } from "@engine/runtime/GameState";
import type { GameObject } from "@engine/module/game-object/GameObject";

/** Integer slots: the faction to join, and the one to go back to. */
const JOINED_FACTION = 0;
const OWN_FACTION = 1;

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
  }

  onApply(){
    if(this.applied) return;
    // Restored from a save: the target was saved in its borrowed faction.
    if(this.getInt(OWN_FACTION) !== undefined){
      super.onApply();
      return;
    }
    const joined = this.getInt(JOINED_FACTION) | 0;
    if(joined < 1 || !GameState.FactionManager.factions.has(joined)) return;
    if(isCreature(this.object) && this.object.isPC) return;

    this.setInt(OWN_FACTION, this.object.faction?.id ?? this.object.factionId);
    joinFaction(this.object, joined);
    super.onApply();
  }

  onRemove(){
    super.onRemove();
    clearConfusion(this.getSpellId());
    if(this.object && this.getInt(OWN_FACTION) !== undefined){
      joinFaction(this.object, this.getInt(OWN_FACTION));
    }
  }
}

/** Changing sides drops what a creature was doing and makes it look around anew. */
function joinFaction(object: GameObject, factionId: number): void {
  const manager = GameState.FactionManager;
  if(isCreature(object)) manager.RemoveCreatureFromFaction(object);
  object.faction = manager.factions.get(factionId);
  object.factionId = factionId;
  if(isDoor(object) || isPlaceable(object)) return;
  manager.AddCreatureToFaction(object);
  object.clearAllActions(true);
  if(isCreature(object) && !object.isDead() && object.getHP() > 0){
    object.clearVisibleList();
  }
}
