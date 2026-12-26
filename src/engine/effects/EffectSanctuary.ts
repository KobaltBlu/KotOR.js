import { GameEffect } from "@engine/effects/GameEffect";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import type { Creature } from "@engine/module/creature/Creature";

import { rollSanctuarySave, SANCTUARY_BITS } from "@engine/effects/sanctuary";
import { GameState } from "@engine/runtime/GameState";
import { isCreature } from "@engine/module/guards/isCreature";

/**
 * EffectSanctuary. int[4] = Will DC. A hostile viewer that fails the save does
 * not see the creature and stops fighting it. Each viewer saves once and the
 * result stays in its perception list until the effect ends.
 *
 * @file EffectSanctuary.ts
 */
export class EffectSanctuary extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectSanctuary;
    // intList[4] : Will DC 
  }

  onApply(){
    if(this.applied)
      return;
    super.onApply();

    if(!isCreature(this.object)) return;
    const self = this.object as Creature;
    self.perceptionTimer = 3;
    for(const viewer of getViewers(self)){
      viewer.perceptionTimer = 3;
      if(viewer.perceptionList?.some((entry) => entry.object === self)){
        rollSanctuarySave(viewer, self, this.getWillDC());
      }
    }
  }

  onRemove(){
    if(!isCreature(this.object)) return;
    const self = this.object as Creature;
    if(self.effects?.some((e) => e !== this && e?.type === GameEffectType.EffectSanctuary)) return;
    for(const viewer of getViewers(self)){
      viewer.perceptionTimer = 3;
      const entry = viewer.perceptionList?.find((o) => o.object === self);
      if(entry) entry.data &= ~SANCTUARY_BITS;
    }
  }

  getWillDC(): number {
    return this.getInt(4) || 0;
  }
}

function getViewers(self: Creature): Set<Creature> {
  const viewers = new Set<Creature>([
    ...(self.area?.creatures ?? []),
    ...(GameState.PartyManager?.party ?? []),
  ]);
  viewers.delete(self);
  return viewers;
}
