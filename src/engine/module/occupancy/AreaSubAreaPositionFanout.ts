import type { Creature } from "@engine/module/creature/Creature";
import type { XYPoint } from "@engine/module/occupancy/geometry";

export class AreaSubAreaPositionFanout {
  /**
   * @param walkedFrom Where the creature walked from. Left out for a jump,
   *   which only counts where it lands.
   */
  static update(creature: Creature, walkedFrom?: XYPoint): void {
    const triggers = creature.area?.triggers ?? [];
    const areaEffects = creature.area?.areaOfEffects ?? [];

    const crossed = walkedFrom
      ? triggers.filter((trigger) => trigger.isCrossedBy(walkedFrom, creature.position))
      : [];
    const wasInAZone = crossed.length > 0 && this.isInAZone(creature);
    const wasInside = crossed.map((trigger) => trigger.isInside(creature));

    for(let i = 0; i < triggers.length; i++){
      triggers[i].updateObjectInside(creature);
    }

    // Trigger transitions are observable before area-effect transitions.
    const areaEffectCount = areaEffects.length;
    for(let i = 0; i < areaEffectCount; i++){
      areaEffects[i].updateObjectInside(creature);
    }

    // A trigger crossed within one step counts only while the creature is in
    // some zone before or after it.
    if(!crossed.length || !(wasInAZone || this.isInAZone(creature, true))) return;
    for(let i = 0; i < crossed.length; i++){
      const isInside = crossed[i].isInside(creature);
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
