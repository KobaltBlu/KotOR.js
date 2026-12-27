import { Vector3 } from "@math";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { GFFObject } from "@core/resource/GFFObject";
import { ResourceLoader } from "@engine/loaders";
import { GameState } from "@engine/runtime/GameState";
import type EngineLocation from "@engine/runtime/EngineLocation";
import type { Area } from "@engine/module/area/Area";
import type { Creature } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";
import { layItemOnGround } from "@engine/module/groundItem";
import { computeHeightAtPoint, findOpenWalkLocation } from "@engine/pathfinding/openWalkLocation";

const SAFE_SPOT_RADIUS = 20;

/**
 * A created creature stands at the nearest free spot to the location, on the
 * floor. With nowhere free it stays at the location itself.
 */
export function standCreatedCreature(creature: Creature, area: Area, position: Vector3): void {
  const spot = new Vector3();
  const found = findOpenWalkLocation(area, position, spot, {
    radius: SAFE_SPOT_RADIUS,
    owner: creature,
    requireLineOfSight: true,
  });
  creature.position.copy(found ? spot : position);
  creature.position.z = computeHeightAtPoint(area, creature.position);
}

/** The creature's first two seconds go to its entrance. */
export function playCreatureEntrance(creature: Creature): void {
  const action = new GameState.ActionFactory.ActionAppear();
  action.clearable = false;
  creature.actionQueue.add(action);
}

/** An item lying in the area, for CreateObject and CreateItemOnFloor. */
export function createGroundItem(resref: string, area: Area, location: EngineLocation): Item | undefined {
  const buffer = ResourceLoader.loadCachedResource(ResourceTypes.uti, resref);
  if(!buffer){
    console.error('Failed to load item template', resref);
    return undefined;
  }
  const item = new GameState.Module.Area.Item(new GFFObject(buffer));
  item.load();
  if(location){
    item.position.copy(location.position);
    item.xOrientation = location.rotation.x;
    item.yOrientation = location.rotation.y;
    item.zOrientation = location.rotation.z;
  }
  void layItemOnGround(item, area);
  return item;
}

export function createWaypoint(resref: string, area: Area, location: EngineLocation): void {
  const buffer = ResourceLoader.loadCachedResource(ResourceTypes.utw, resref);
  if(!buffer){
    console.error('Failed to load waypoint template', resref);
    return;
  }
  const waypoint = new GameState.Module.Area.Waypoint(new GFFObject(buffer));
  waypoint.load();
  if(location){
    waypoint.position.copy(location.position);
    waypoint.xOrientation = location.rotation.x;
    waypoint.yOrientation = location.rotation.y;
    waypoint.zOrientation = location.rotation.z;
    waypoint.rotation.z = location.getFacing();
  }
  area.attachObject(waypoint);
  area.areaMap?.addMapNote(waypoint);
}
