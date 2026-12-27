import { ModuleDoorOpenState } from "@core/enums/module/ModuleDoorOpenState";
import { ModulePlaceableState } from "@core/enums/module/ModulePlaceableState";
import { SkillType } from "@core/enums/nwscript/SkillType";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Creature } from "@engine/module/creature/Creature";
import type { Door } from "@engine/module/door/Door";
import type { Placeable } from "@engine/module/Placeable";
import { getOpenLockDC } from "@engine/actions/lockPicking";
import { isCreature } from "@engine/module/guards/isCreature";
import { isDoor } from "@engine/module/guards/isDoor";
import { isPlaceable } from "@engine/module/guards/isPlaceable";
import { GameState } from "@engine/runtime/GameState";

/** DOOR_ACTION_* / PLACEABLE_ACTION_* (the two share values). */
export const OBJECT_ACTION_OPEN = 0;
export const OBJECT_ACTION_UNLOCK = 1;
export const OBJECT_ACTION_BASH = 2;
export const OBJECT_ACTION_IGNORE = 3;
export const OBJECT_ACTION_KNOCK = 4;

/** Spell id the Knock action asks the Force points for. */
const SPELL_KNOCK = 0x5d;

/**
 * GetIsDoorActionPossible / GetIsPlaceableObjectActionPossible, which both
 * games answer the same way for doors and placeables:
 * - only a creature asking about a non-static object gets TRUE;
 * - OPEN: the object is closed and unlocked;
 * - UNLOCK: locked, no key needed, and Security rank >= 1 with rank + 20
 *   reaching the lock DC;
 * - BASH: the object is not plot (locked or not);
 * - IGNORE: always;
 * - KNOCK: not plot, no key needed, and the creature has a class and the Force
 *   points for it. It need not know the power.
 */
export function isObjectActionPossible(
  caller: GameObject | undefined,
  target: GameObject | undefined,
  action: number,
  forDoor: boolean
): boolean {
  if(!isCreature(caller)){
    return false;
  }
  const creature = caller as Creature;
  const door = forDoor && isDoor(target) ? target as Door : undefined;
  const placeable = !forDoor && isPlaceable(target) ? target as Placeable : undefined;
  const object = door || placeable;
  if(!object || object.static){
    return false;
  }

  switch(action){
    case OBJECT_ACTION_OPEN:
      if(door){
        return door.openState == ModuleDoorOpenState.CLOSED && !door.locked;
      }
      return placeable.state == ModulePlaceableState.CLOSED && !placeable.locked;
    case OBJECT_ACTION_UNLOCK: {
      if(!object.locked || object.keyRequired){
        return false;
      }
      const rank = creature.getSkillRank(SkillType.SECURITY);
      return rank >= 1 && getOpenLockDC(object) <= rank + 20;
    }
    case OBJECT_ACTION_BASH:
      return !object.plot;
    case OBJECT_ACTION_IGNORE:
      return true;
    case OBJECT_ACTION_KNOCK:
      return !object.plot && !object.keyRequired && creature.classes.length > 0
        && creature.hasForcePointsFor(new GameState.TalentSpell(SPELL_KNOCK));
  }
  return false;
}
