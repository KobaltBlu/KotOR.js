import type { GameObject } from "@engine/module/game-object/GameObject";
import { isCreature } from "@engine/module/guards/isCreature";
import { isDoor } from "@engine/module/guards/isDoor";
import { isEncounter } from "@engine/module/guards/isEncounter";
import { isPlaceable } from "@engine/module/guards/isPlaceable";
import { isTrigger } from "@engine/module/guards/isTrigger";

/** INVALID_STANDARD_FACTION */
export const INVALID_STANDARD_FACTION = -1;

/**
 * GetStandardFaction: the faction id of a creature, door, encounter, placeable
 * or trigger, or INVALID_STANDARD_FACTION for anything else (including
 * OBJECT_INVALID). The id is returned as is, not limited to the standard
 * faction range.
 */
export function getStandardFaction(object: GameObject | undefined): number {
  if(!object) return INVALID_STANDARD_FACTION;
  if(
    !isCreature(object) &&
    !isDoor(object) &&
    !isEncounter(object) &&
    !isPlaceable(object) &&
    !isTrigger(object)
  ){
    return INVALID_STANDARD_FACTION;
  }
  // ChangeFaction and combat surrender swap the faction object without
  // touching factionId, so the live faction wins.
  const id = object.faction?.id ?? object.factionId;
  return typeof id === 'number' ? id : INVALID_STANDARD_FACTION;
}
