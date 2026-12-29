import { Vector3 } from "@math";
import { findOpenWalkLocation } from "@engine/pathfinding/openWalkLocation";
import { GameState } from "@engine/runtime/GameState";
import type { Creature } from "@engine/module/creature/Creature";

const SAFE_SPOT_RADIUS = 20;

/**
 * TSL ChangeObjectAppearance: the creature takes the new look for good and moves
 * to the nearest spot its new size fits. A disguised creature is left as it is.
 */
export function changeAppearance(creature: Creature, appearance: number): void {
  if(creature.pm_IsDisguised) return;
  if(!GameState.AppearanceManager.GetCreatureAppearanceById(appearance)) return;

  creature.setAppearance(appearance);
  creature.pm_Appearance = appearance;
  void creature.loadModel();

  const spot = new Vector3();
  if(creature.area && findOpenWalkLocation(creature.area, creature.position, spot, {
    radius: SAFE_SPOT_RADIUS,
    owner: creature,
    requireLineOfSight: true,
  })){
    creature.position.copy(spot);
  }
}
