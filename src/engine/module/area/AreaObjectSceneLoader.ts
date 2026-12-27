import { Node } from "@gpu/scene/Node";
import { Vector3 } from "@math";
import { GameObjectConstant } from "@core/enums/module/GameObjectConstant";
import { invalidateStaticBlockerGrid } from "@engine/pathfinding/staticBlockerGrid";
import { findOpenWalkLocation } from "@engine/pathfinding/openWalkLocation";
import { getWalkHeightAt } from "@engine/pathfinding/walkLineClear";
import type { Creature } from "@engine/module/creature/Creature";
import type { Area } from "@engine/module/area/Area";
import { AreaRoom } from "@engine/module/area/AreaRoom";
import { showGroundItem } from "@engine/module/groundItem";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { OdysseyWalkMesh } from "@engine/odyssey/OdysseyWalkMesh";
import { MDLLoader } from "@engine/loaders/MDLLoader";
import { Utility } from "@core/utility/Utility";
import {
  getDefaultAreaLoadContext,
  type AreaLoadContext,
} from "@engine/module/area/AreaLoadContext";

/** How far from its place an area's creature may be put to find it room to stand. */
const PLACEMENT_RADIUS = 20;

/**
 * Put a creature on the nearest spot it can stand on. Only the walkmesh and the
 * creatures placed before it count: doors and placeables come later.
 */
function settleOnSafeSpot(area: Area, creature: Creature, index: number): void {
  const placedSoFar: Area = Object.create(area, {
    creatures: { value: area.creatures.slice(0, index) },
    doors: { value: [] },
    placeables: { value: [] },
  });
  const spot = new Vector3();
  if(findOpenWalkLocation(placedSoFar, creature.position, spot, {
    radius: PLACEMENT_RADIUS,
    requireLineOfSight: true,
    owner: creature,
    allowPartyCreatures: true,
  })){
    creature.position.copy(spot);
  }
}

/**
 * Per-type scene asset loaders for area rooms and GIT object lists.
 * Orchestration order lives in AreaSceneBootstrap.
 */
export class AreaObjectSceneLoader {
  /**
   * Load the area's rooms
   */
  static async loadRooms(
    area: Area,
    context: AreaLoadContext = getDefaultAreaLoadContext(),
  ): Promise<void> {
    console.log('Loading Rooms');
    area.walkEdges = [];
    area.walkFaces = [];

    const groups = context.getSceneGroups();

    // Start every room MDL/MDX read up front so the I/O overlaps; the build loop
    // below stays sequential and joins each in-flight load.
    void MDLLoader.loader.prefetch(
      area.rooms
        .map((room) => room.roomName)
        .filter((name) => !Utility.is2daNULL(name)),
    );

    for(let i = 0; i < area.rooms.length; i++){
      const room = area.rooms[i];
      const model = await room.loadModel();
      if(model){
        if(typeof model.wok != 'undefined'){
          area.walkEdges = [...area.walkEdges, ...model.wok.edges.values()];
          area.walkFaces = [...area.walkFaces, ...model.wok.walkableFaces];
        }

        model.name = room.roomName;
        groups.rooms.add(room.container);

        room.computeBoundingBox();
      }
    }

    for(let j = 0; j < area.rooms.length; j++){
      area.rooms[j].linkRooms();
    }

    //Room Linking Pass 2
    for(let i = 0, iLen = area.rooms.length; i < iLen; i++ ){
      let room1 = area.rooms[i];
      //Look for all rooms that can see this room
      for(let j = 0, jLen = area.rooms.length; j < jLen; j++){
        let room2 = area.rooms[j];
        if(room2 instanceof AreaRoom){
          const room1_room_links = area.visObject.getRoom(room1.roomName)?.rooms || [];
          const room2_room_links = area.visObject.getRoom(room2.roomName)?.rooms || [];
          const room2_links_to_room1 = room2_room_links.indexOf(room1.roomName) >= 0;
          const room1_links_to_room2 = room1_room_links.indexOf(room2.roomName) >= 0;

          const should_link = room2_links_to_room1 || room1_links_to_room2;
          if(should_link && !room1.linkedRooms.has(room2.roomName)){
            room1.addLinkedRoom(room2);
          }

          if(should_link && !room2.linkedRooms.has(room1.roomName)){
            room2.addLinkedRoom(room1);
          }
        }
      }
      area.walkmesh_rooms = [room1].concat(Array.from(room1.linkedRooms.values()));
    }
  }

  /**
   * Load the area's doors
   */
  static async loadDoors(
    area: Area,
    context: AreaLoadContext = getDefaultAreaLoadContext(),
  ): Promise<void> {
    console.log('Loading Doors');
    const groups = context.getSceneGroups();
    for(let i = 0; i < area.doors.length; i++){
      const door = area.doors[i];
      try{
        door.load();
        door.rotation.set(0, 0, door.getBearing());
        door.facing = door.getBearing();
        const model = await door.loadModel();
        door.computeBoundingBox();
        const dwk = await door.loadWalkmesh(model.name);

        try{
          model.userData.walkmesh = dwk;
        }catch(e){
          console.error('Failed to add dwk', model.name, dwk, e);
        }

        if(door.model instanceof GpuOdysseyModel){
          door.model.computeWorldBounds(door.box);
        }

        if(door.openState){
          door.model.playAnimation('opened1', true);
        }
        door.getCurrentRoom();
        groups.doors.add( door.container );
      }catch(e){
        console.error(e);
      }
    }
    invalidateStaticBlockerGrid(area);
  }

  /**
   * Load the area's placeables
   */
  static async loadPlaceables(
    area: Area,
    context: AreaLoadContext = getDefaultAreaLoadContext(),
  ): Promise<void> {
    console.log('Loading Placeables');
    const groups = context.getSceneGroups();
    for(let i = 0; i < area.placeables.length; i++){
      const plc = area.placeables[i];
      plc.load();
      plc.position.set(plc.getX(), plc.getY(), plc.getZ());
      plc.rotation.set(0, 0, plc.getBearing());
      const model = await plc.loadModel();
      groups.placeables.add( plc.container );
      // A saved bag can be hidden behind a kept corpse, but kept corpses are
      // not restored with the area. Without its corpse the bag is the only
      // way to reach the loot, so show it (same rule as placeInArea).
      if(plc.isBodyBag && !plc.isBodyBagVisible
        && !area.corpseCache?.hasSourceCreatureId(plc.sourceCreatureId)){
        plc.setBodyBagVisible(true);
      }
      const pwk = await plc.loadWalkmesh(model.name);
      plc.computeBoundingBox();

      if(pwk){
        // Verts stay local; LocalToWorld is matrixWorld (pose + BWM header.position).
        plc.syncWalkmeshMatrix();
      }

      plc.getCurrentRoom();
      plc.position.set(plc.getX(), plc.getY(), plc.getZ());
      plc.markCollisionBoundsDirty('placement');
      plc.computeBoundingBox();
      plc.room?.markCollisionPlaceablesDirty?.();
    }
    // Any query during load built the blocker grid from unposed objects
    // (position 0,0 / empty boxes) — rebuild now that placeables are placed.
    invalidateStaticBlockerGrid(area);
  }

  /**
   * Load the area's waypoints
   */
  static async loadWaypoints(
    area: Area,
    context: AreaLoadContext = getDefaultAreaLoadContext(),
  ): Promise<void> {
    console.log('Loading Waypoints');
    const groups = context.getSceneGroups();
    for(let i = 0; i < area.waypoints.length; i++){
      const waypnt = area.waypoints[i];
      waypnt.load();
      // Waypoints rest on the floor, or at height 0 where there is none.
      const floor = getWalkHeightAt(area, waypnt.position);
      waypnt.position.z = Number.isFinite(floor) ? floor : 0;
      const wpObj = new Node();
      wpObj.name = waypnt.getTag();
      wpObj.position.copy(waypnt.position);
      wpObj.quaternion.setFromAxisAngle(new Vector3(0,0,1), Math.atan2(-waypnt.getYOrientation(), -waypnt.getXOrientation()));
      waypnt.rotation.z = Math.atan2(-waypnt.getYOrientation(), -waypnt.getXOrientation()) + Math.PI/2;
      groups.waypoints.add(wpObj);

      let _distance = 1000000000;
      let _currentRoom = null;
      let roomCenter = new Vector3();
      for(let i = 0; i < area.rooms.length; i++){
        let room = area.rooms[i];
        if(room?.model){
          if(room.box.containsPoint(wpObj.position)){
            room.box.getCenter(roomCenter);
            let distance = wpObj.position.distanceTo(roomCenter);
            if(distance < _distance){
              _distance = distance;
              _currentRoom = room;
            }
          }
        }
      }
      wpObj.userData.area = _currentRoom;
      area.areaMap.addMapNote(waypnt);
    }
  }

  /**
   * Load the area's encounters
   */
  static async loadEncounters(
    area: Area,
    context: AreaLoadContext = getDefaultAreaLoadContext(),
  ): Promise<void> {
    console.log('Loading Encounters');
    const groups = context.getSceneGroups();
    for(let i = 0; i < area.encounters.length; i++){
      const encounter = area.encounters[i];
      try{
        encounter.load();
      }catch(e){
        console.error(e);
      }
    }
  }

  /**
   * Load the area's Area of Effects
   */
  static async loadAreaEffects(
    area: Area,
    context: AreaLoadContext = getDefaultAreaLoadContext(),
  ): Promise<void> {
    console.log('Loading AreaEffects');
    const groups = context.getSceneGroups();
    for(let i = 0; i < area.areaOfEffects.length; i++){
      try{
        const aoe = area.areaOfEffects[i];
        aoe.load();
        groups.effects.add( aoe.container );
      }catch(e){
        console.error(e);
      }
    }
    for(let i = 0; i < area.areaOfEffects.length; i++){
      const aoe = area.areaOfEffects[i];
      if(
        Number.isFinite(aoe.linkedToObjectId) &&
        aoe.linkedToObjectId !== GameObjectConstant.OBJECT_INVALID
      ){
        aoe.linkedToObject = context.getObjectById(aoe.linkedToObjectId);
      }
    }
  }

  /**
   * Load the area's triggers
   */
  static async loadTriggers(
    area: Area,
    context: AreaLoadContext = getDefaultAreaLoadContext(),
  ): Promise<void> {
    console.log('Loading Triggers');
    const groups = context.getSceneGroups();
    for(let i = 0; i < area.triggers.length; i++){
      try{
        const trig = area.triggers[i];
        trig.load();
      }catch(e){
        console.error(e);
      }
    }
  }

  /**
   * Load the area's creatures
   */
  static async loadCreatures(
    area: Area,
    context: AreaLoadContext = getDefaultAreaLoadContext(),
  ): Promise<void> {
    console.log('Loading Creatures');
    const groups = context.getSceneGroups();
    for(let i = 0; i < area.creatures.length; i++){
      try{
        const creature = area.creatures[i];
        creature.load();
        const model = await creature.loadModel();
        creature.model.userData.gameObject = creature;

        creature.setFacing(-Math.atan2(creature.getXOrientation(), creature.getYOrientation()), true);

        model.hasCollision = true;
        model.name = creature.getTag();
        groups.creatures.add( creature.container );

        settleOnSafeSpot(area, creature, i);
        creature.getCurrentRoom();
        creature.settleWalkableAttachment();
        creature.update(0.0000000000000000000001);
        creature.computeBoundingBox();
      }catch(e){
        console.error(e);
      }
    }
  }

  /**
   * Load ground items (GIT List) — scene placement after creatures.
   * Shown the same way as items dropped later.
   */
  static async loadItems(
    area: Area,
    context: AreaLoadContext = getDefaultAreaLoadContext(),
  ): Promise<void> {
    console.log('Loading Items');
    const groups = context.getSceneGroups();
    for(const item of area.items.slice()){
      try{
        item.placedInWorld = true;
        if(!item.load()){
          area.detachObject(item);
          item.destroy();
          continue;
        }
        await showGroundItem(item, groups.placeables);
      }catch(e){
        console.error(e);
      }
    }
  }

  /**
   * Load the area's stores
   */
  static async loadStores(area: Area): Promise<void> {
    console.log('Loading Stores');
    for(let i = 0; i < area.stores.length; i++){
      try{
        const store = area.stores[i];
        store.load();
      }catch(e){
        console.error(e);
      }
    }
  }

  /**
   * Load the area's sounds
   */
  static async loadsounds(area: Area): Promise<void> {
    console.log('Loading Sound Emitter');
    for(let i = 0; i < area.sounds.length; i++){
      try{
        const sound = area.sounds[i];
        sound.load();
        await sound.loadSound();
      }catch(e){
        console.error(e);
      }
    }
  }

  /**
   * Load the area's static cameras
   */
  static async loadCameras(
    area: Area,
    context: AreaLoadContext = getDefaultAreaLoadContext(),
  ): Promise<void> {
    console.log('Loading Cameras');
    const staticCameras = context.getStaticCameras();
    for(let i = 0; i < area.cameras.length; i++){
      const camera = area.cameras[i];
      camera.load();
      staticCameras.push(camera.perspectiveCamera);
    }
  }
}
