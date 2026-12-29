import type { Creature } from "@engine/module/creature/Creature";
import { isMultiplayerGuest } from "@engine/multiplayer/multiplayerRole";
import { isEncounter } from "@engine/module/guards/isEncounter";
import type { XYPoint } from "@engine/module/occupancy/geometry";

export class AreaSubAreaPositionFanout {
  /**
   * @param walkedFrom Where the creature walked from. Left out for a jump,
   *   which only counts where it lands.
   */
  static update(creature: Creature, walkedFrom?: XYPoint): void {
    // Stepping on something counts on the host only.
    if(isMultiplayerGuest()) return;
    const triggers = creature.area?.triggers ?? [];
    const areaEffects = creature.area?.areaOfEffects ?? [];

    const crossed = walkedFrom
      ? [...triggers, ...areaEffects, ...(creature.area?.encounters ?? [])]
        .filter((zone) => zone.isCrossedBy(walkedFrom, creature.position))
      : [];
    const wasInAZone = crossed.length > 0 && this.isInAZone(creature);
    const wasInside = crossed.map((zone) => zone.isInside(creature));

    for(let i = 0; i < triggers.length; i++){
      triggers[i].updateObjectInside(creature);
    }

    // Trigger transitions are observable before area-effect transitions.
    const areaEffectCount = areaEffects.length;
    for(let i = 0; i < areaEffectCount; i++){
      areaEffects[i].updateObjectInside(creature);
    }

    // A zone crossed within one step counts only while the creature is in
    // some zone before or after it.
    if(!crossed.length || !(wasInAZone || this.isInAZone(creature, true))) return;
    for(let i = 0; i < crossed.length; i++){
      const zone = crossed[i];
      const isInside = isEncounter(zone) ? zone.containsPoint(creature.position) : zone.isInside(creature);
      if(isInside === wasInside[i]) crossed[i].onCrossed(creature, isInside);
    }
  }

  /** Encounters keep their own list, so after a step (`moved`) their area is tested directly. */
  private static isInAZone(creature: Creature, moved = false): boolean {
    const area = creature.area;
    return !!(
      area?.triggers?.some((trigger) => trigger.isInside(creature)) ||
      area?.areaOfEffects?.some((effect) => effect.isInside(creature)) ||
      area?.encounters?.some((encounter) => moved ? encounter.isInsideBoundingBox(creature) : encounter.isInside(creature))
    );
  }
}
