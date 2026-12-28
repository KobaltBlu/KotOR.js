import { NWModuleObjectType } from "@core/enums/nwscript/NWModuleObjectType";
import { GameState } from "@engine/runtime/GameState";
import type { AreaEffect } from "@engine/module/AreaEffect";
import type { Encounter } from "@engine/module/encounter/Encounter";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Trigger } from "@engine/module/Trigger";
import { isAreaOfEffect } from "@engine/module/guards/isAreaOfEffect";
import { isCreature } from "@engine/module/guards/isCreature";
import { isEncounter } from "@engine/module/guards/isEncounter";
import { isPlaceable } from "@engine/module/guards/isPlaceable";
import { isTrigger } from "@engine/module/guards/isTrigger";
import { containsXYPolygon } from "@engine/module/occupancy";

/**
 * GetFirstInPersistentObject / GetNextInPersistentObject.
 *
 * Both games walk the area's objects from west to east and give the script
 * those standing in the zone right now, whether or not the zone has noticed
 * them enter. The zone keeps the place between calls.
 *
 * @file persistentZone.ts
 */

type Zone = Trigger | AreaEffect | Encounter;

function isZone(object: GameObject): object is Zone {
  return isTrigger(object) || isAreaOfEffect(object) || isEncounter(object);
}

function getWestEast(zone: Zone): [number, number] {
  if(isAreaOfEffect(zone)){
    const radius = zone.radius || 0;
    return [zone.position.x - radius, zone.position.x + radius];
  }
  return [zone.box.min.x, zone.box.max.x];
}

function isResident(zone: Zone, object: GameObject): boolean {
  if(isEncounter(zone)) return containsXYPolygon(object.position, zone.vertices);
  const inside = isAreaOfEffect(zone) ? zone.isInsideBoundingBox(object) : (zone as Trigger).containsPoint(object.position);
  if(!inside) return false;
  if(isCreature(object)) return object.getHP() >= 1;
  return (isPlaceable(object) && !!object.plot) || !object.isDead();
}

/** One OBJECT_TYPE_* or all of them. Types added together match nothing, as in both games. */
function isOfType(object: GameObject, objectType: number): boolean {
  return objectType === NWModuleObjectType.ALL ||
    GameState.GameObjectManager.getNWObjectTypeMask(object) === objectType;
}

function walk(zone: Zone, start: number, east: number, objectType: number): GameObject | undefined {
  const objects = zone.area.gameObjects;
  for(let i = start; i < objects.length; i++){
    const object = objects[i] as GameObject & { serverDestroyed?: boolean; isRetainedCorpse?: boolean };
    // Kept for display only.
    if(object.destroyed || object.serverDestroyed || object.isRetainedCorpse) continue;
    if(!isOfType(object, objectType)) continue;
    if(object.position.x > east){
      if(!isEncounter(zone)) zone.residentCursor = 0;
      return undefined;
    }
    if(isResident(zone, object)){
      zone.residentCursor = i + 1;
      return object;
    }
    // For an encounter both games give up at the first one standing outside.
    if(isEncounter(zone)) return undefined;
  }
  return undefined;
}

export function firstInPersistentObject(zone: GameObject, objectType: number, persistentZone: number): GameObject | undefined {
  if(!isZone(zone) || !zone.area || persistentZone) return undefined;
  const [west, east] = getWestEast(zone);
  return walk(zone, zone.area.getFirstObjectIndexByX(west), east, objectType);
}

export function nextInPersistentObject(zone: GameObject, objectType: number, persistentZone: number): GameObject | undefined {
  if(!isZone(zone) || !zone.area || persistentZone) return undefined;
  // Both games skip one object here for an encounter.
  const start = zone.residentCursor + (isEncounter(zone) ? 1 : 0);
  return walk(zone, start, getWestEast(zone)[1], objectType);
}
