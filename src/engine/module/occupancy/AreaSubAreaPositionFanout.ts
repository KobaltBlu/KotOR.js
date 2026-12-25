import type { Creature } from "@engine/module/creature/Creature";
import { isMultiplayerGuest } from "@engine/multiplayer/multiplayerRole";

export class AreaSubAreaPositionFanout {
  static update(creature: Creature): void {
    // Stepping on something counts on the host only.
    if(isMultiplayerGuest()) return;
    const triggers = creature.area?.triggers;
    if(triggers){
      for(let i = 0; i < triggers.length; i++){
        triggers[i].updateObjectInside(creature);
      }
    }

    // Trigger transitions are observable before area-effect transitions.
    const areaEffects = creature.area?.areaOfEffects;
    const areaEffectCount = areaEffects?.length || 0;
    for(let i = 0; i < areaEffectCount; i++){
      areaEffects[i].updateObjectInside(creature);
    }
  }
}
