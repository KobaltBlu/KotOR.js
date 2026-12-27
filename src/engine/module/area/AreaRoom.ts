import { GameObject } from "@engine/module/game-object/GameObject";
import type { Area } from "@engine/module/area/Area";
import type { Creature } from "@engine/module/creature/Creature";
import type { Door } from "@engine/module/door/Door";
import type { Encounter } from "@engine/module/encounter/Encounter";
import type { Placeable } from "@engine/module/Placeable";
import type { Sound } from "@engine/module/Sound";
import type { Trigger } from "@engine/module/Trigger";
import { Box3, Vector3 } from "@math";
import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import type { OdysseyFace3 } from "@engine/render/odyssey";
import { Group } from "@gpu/scene/Node";
import { AreaRoomModel } from "@engine/module/area/AreaRoomModel";
import { freezeWorldContainer } from "@engine/render/worldMatrix";
import { Utility } from "@core/utility/Utility";
import { OdysseyWalkMesh } from "@engine/odyssey";
import { BinaryReader } from "@core/binary/BinaryReader";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { MDLLoader, ResourceLoader } from "@engine/loaders";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { BitWise } from "@core/utility/BitWise";
import { VISObject } from "@core/resource/VISObject";
import { IVISRoom } from "@core/interface";
import { CollisionContext } from "@engine/movement/CollisionContext";
import { RoomPartSounds, type RoomPartLocator, type RoomPartSound } from "@engine/module/area/RoomPartSounds";
import { ANIM_RUN_STACK_CAP } from "@engine/odyssey/AnimRun";

/** Scripted clips a room can run together, leaving its model room for its own. */
const MAX_SCRIPT_ANIMATIONS = ANIM_RUN_STACK_CAP - 2;

type CollisionPlaceableBVHEntry = {
  placeable: Placeable;
  box: Box3;
  center: Vector3;
};

type CollisionPlaceableBVHNode = {
  box: Box3;
  left?: CollisionPlaceableBVHNode;
  right?: CollisionPlaceableBVHNode;
  entries?: CollisionPlaceableBVHEntry[];
};

class CollisionPlaceableBVH {
  private static readonly LEAF_SIZE = 8;
  private root?: CollisionPlaceableBVHNode;
  private _size = new Vector3();

  build(entries: CollisionPlaceableBVHEntry[]): void {
    this.root = entries.length ? this.buildNode(entries.slice()) : undefined;
  }

  query(box: Box3, out: Placeable[]): Placeable[] {
    this.queryNode(this.root, box, out);
    return out;
  }

  private buildNode(entries: CollisionPlaceableBVHEntry[]): CollisionPlaceableBVHNode {
    const nodeBox = new Box3().makeEmpty();
    for(let i = 0, len = entries.length; i < len; i++){
      nodeBox.union(entries[i].box);
    }

    if(entries.length <= CollisionPlaceableBVH.LEAF_SIZE){
      return { box: nodeBox, entries };
    }

    nodeBox.getSize(this._size);
    const axis = this._size.x >= this._size.y && this._size.x >= this._size.z
      ? 'x'
      : (this._size.y >= this._size.z ? 'y' : 'z');

    entries.sort((a, b) => a.center[axis] - b.center[axis]);
    const mid = Math.max(1, Math.floor(entries.length / 2));

    return {
      box: nodeBox,
      left: this.buildNode(entries.slice(0, mid)),
      right: this.buildNode(entries.slice(mid)),
    };
  }

  private queryNode(node: CollisionPlaceableBVHNode | undefined, box: Box3, out: Placeable[]): void {
    if(!node || !node.box.intersectsBox(box)) return;
    if(node.entries){
      for(let i = 0, len = node.entries.length; i < len; i++){
        const entry = node.entries[i];
        if(entry.box.intersectsBox(box)){
          out.push(entry.placeable);
        }
      }
      return;
    }

    this.queryNode(node.left, box, out);
    this.queryNode(node.right, box, out);
  }
}
/**
* AreaRoom class.
*
* Class representing rooms found in modules areas.
*
* KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
*
* @file AreaRoom.ts
* @author KobaltBlu <https://github.com/KobaltBlu>
* @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
* @memberof KotOR
*/
export class AreaRoom {
  ambientScale: number = 0;
  envAudio: number = 0;
  /** ARE Rooms.DisableWeather — suppress weather FX in this room. */
  disableWeather: boolean = false;
  /** ARE Rooms.ForceRating (TSL): how strongly the Force runs in this room, a percentage. */
  forceRating: number = 0;
  /** ARE Rooms.PartSounds: what the room model's parts sound like. */
  partSounds: RoomPartSound[] = [];
  /** Those sounds, once the room's model is up. */
  soundingParts?: RoomPartSounds;
  /** scriptloopNN clip PlayRoomAnimation last started (loops forever), or '' for none. */
  scriptAnimation = '';
  /** Every scripted clip still running, newest last: KotOR adds each to the others, TSL runs one at a time. */
  scriptAnimations: string[] = [];
  roomName: string;
  visObject: VISObject;
  box: Box3;
  /** What stands in the room, by its middle seen from above; empty when the room holds nothing (a sky). */
  readonly objectBox = new Box3();
  area: Area;
  position: Vector3;
  /** The room's model as the game sees it (MDL, VIS state, bounds); the area view draws it. */
  model: AreaRoomModel;
  objectType: number = GameObjectType.AreaRoom;
  container: Group;
  context: any;
  collisionContext: CollisionContext;

  doors: Door[] = [];
  placeables: Placeable[] = [];
  collisionPlaceables: Placeable[] = [];
  private collisionPlaceablesDirty = true;
  private collisionPlaceablesScratch: Placeable[] = [];
  private collisionPlaceablesDynamic: Placeable[] = [];
  private collisionPlaceableBVHEntries: CollisionPlaceableBVHEntry[] = [];
  private collisionPlaceableBVH = new CollisionPlaceableBVH();
  creatures: Creature[] = [];
  triggers: Trigger[] = [];
  encounters: Encounter[] = [];
  sounds: Sound[] = [];
  /** Parent group of grass bin meshes (owned by GrassManager). */
  linkedRoomData: IVISRoom[] = [];
  linkedRoomNames: string[] = [];
  linkedRooms: Map<string, AreaRoom> = new Map<string, AreaRoom>();
  linkedRoomsArray: AreaRoom[] = [];

  constructor( roomName: string, area: Area ){
    this.roomName = roomName?.toLocaleLowerCase();
    this.area = area;
    this.context = GameState;

    this.container = new Group();
    this.container.userData.gameObject = this;
    this.position = this.container.position;
    this.box = new Box3();
    this.model = null;
    // Walkmesh ownership only — creature collision paths are unused on rooms.
    this.collisionContext = new CollisionContext(this as unknown as GameObject);
  }

  /** @deprecated Use collisionContext — alias during rename window. */
  get collisionManager(): CollisionContext {
    return this.collisionContext;
  }
  set collisionManager(value: CollisionContext){
    this.collisionContext = value;
  }

  /** The room's model is up: give its parts their sounds. */
  startPartSounds(locate: RoomPartLocator){
    this.soundingParts?.destroy();
    this.soundingParts = this.partSounds.length ? new RoomPartSounds(this.partSounds, locate) : undefined;
  }

  setAmbientScale(scale: number){
    this.ambientScale = scale;
  }

  setEnvAudio(audio: number){
    this.envAudio = audio;
  }

  setDisableWeather(disabled: boolean){
    this.disableWeather = !!disabled;
  }

  isVisible(){
    return !!this.model?.visible;
  }

  #boxSize: Vector3 = new Vector3();
  detectChildObjects(){
    this.box.getSize(this.#boxSize);
    const box = this.box.clone().expandByVector(this.#boxSize);
    this.doors = [];
    this.placeables = [];
    this.sounds = [];
    this.markCollisionPlaceablesDirty();

    for(let i = 0, len = this.area.doors.length; i < len; i++){
      const object = this.area.doors[i] as Door;
      if(object && (box.containsBox(object.box) || box.containsPoint(object.position) || box.intersectsSphere(object.sphere))){
        this.attachChildObject(object);
      }
    }

    for(let i = 0, len = this.area.placeables.length; i < len; i++){
      const object = this.area.placeables[i] as Placeable;
      if(object && (box.containsBox(object.box) || box.containsPoint(object.position) || box.intersectsSphere(object.sphere))){
        this.attachChildObject(object);
      }
    }

    for(let i = 0, len = this.area.sounds.length; i < len; i++){
      const object = this.area.sounds[i] as Sound;
      if(!object.positional){ continue; }

      if(object && (box.containsBox(object.box) || box.containsPoint(object.position) || box.intersectsSphere(object.sphere))){
        this.attachChildObject(object);
      }
    }
  }

  attachChildObject(object: GameObject){
    if(BitWise.InstanceOf(object?.objectType, GameObjectType.Creature)){
      if(this.creatures.indexOf(object as Creature) >= 0) return;
      this.creatures.push(object as Creature);
    }else if (BitWise.InstanceOf(object?.objectType, GameObjectType.Placeable)){
      if(this.placeables.indexOf(object as Placeable) >= 0) return;
      this.placeables.push(object as Placeable);
      this.markCollisionPlaceablesDirty();
    }else if(BitWise.InstanceOf(object?.objectType, GameObjectType.Door)){
      if(this.doors.indexOf(object as Door) >= 0) return;
      this.doors.push(object as Door);
    }else if(BitWise.InstanceOf(object?.objectType, GameObjectType.Trigger)){
      if(this.triggers.indexOf(object as Trigger) >= 0) return;
      this.triggers.push(object as Trigger);
    }else if(BitWise.InstanceOf(object?.objectType, GameObjectType.Encounter)){
      if(this.encounters.indexOf(object as Encounter) >= 0) return;
      this.encounters.push(object as Encounter);
    }else if(BitWise.InstanceOf(object?.objectType, GameObjectType.Sound)){
      if(this.sounds.indexOf(object as Sound) >= 0) return;
      this.sounds.push(object as Sound);
    }
  }

  removeChildObject(object: GameObject){
    if(BitWise.InstanceOf(object?.objectType, GameObjectType.Creature)){
      const idx = this.creatures.indexOf(object as Creature);
      if(idx >= 0){
        this.creatures.splice(idx, 1);
      }
    }else if(BitWise.InstanceOf(object?.objectType, GameObjectType.Placeable)){
      const idx = this.placeables.indexOf(object as Placeable);
      if(idx >= 0){
        this.placeables.splice(idx, 1);
        this.markCollisionPlaceablesDirty();
      }
    }else if(BitWise.InstanceOf(object?.objectType, GameObjectType.Door)){
      const idx = this.doors.indexOf(object as Door);
      if(idx >= 0){
        this.doors.splice(idx, 1);
      }
    }else if(BitWise.InstanceOf(object?.objectType, GameObjectType.Trigger)){
      const idx = this.triggers.indexOf(object as Trigger);
      if(idx >= 0){
        this.triggers.splice(idx, 1);
      }
    }else if(BitWise.InstanceOf(object?.objectType, GameObjectType.Encounter)){
      const idx = this.encounters.indexOf(object as Encounter);
      if(idx >= 0){
        this.encounters.splice(idx, 1);
      }
    }else if(BitWise.InstanceOf(object?.objectType, GameObjectType.Sound)){
      const idx = this.sounds.indexOf(object as Sound);
      if(idx >= 0){
        this.sounds.splice(idx, 1);
      }
    }
  }

  setLinkedRooms(array: IVISRoom[] = []){
    this.linkedRoomData = array;
    this.linkedRoomNames = array.map(room => room.name);
  }

  setPosition(x = 0, y = 0, z = 0){
    this.position.set(x, y, z);
  }

  markCollisionPlaceablesDirty(_reason?: string){
    this.collisionPlaceablesDirty = true;
  }

  private rebuildCollisionPlaceables(){
    this.collisionPlaceables.length = 0;
    this.collisionPlaceablesDynamic.length = 0;
    this.collisionPlaceableBVHEntries.length = 0;

    for(let i = 0, len = this.placeables.length; i < len; i++){
      const placeable = this.placeables[i];
      if(!placeable?.model?.visible) continue;
      const edges = placeable?.collisionManager?.walkmesh?.edges;
      const edgeCount = Array.isArray(edges) ? edges.length : (edges?.size ?? 0);
      if(edgeCount === 0) continue;

      if(placeable.collisionBoundsDirty || placeable.collisionMatrixDirty || !placeable.isStatic?.()){
        placeable.computeBoundingBox?.();
      }

      this.collisionPlaceables.push(placeable);
      if(placeable.isStatic?.()){
        this.collisionPlaceableBVHEntries.push({
          placeable,
          box: placeable.box.clone(),
          center: placeable.box.getCenter(new Vector3()),
        });
      }else{
        this.collisionPlaceablesDynamic.push(placeable);
      }
    }
    this.collisionPlaceableBVH.build(this.collisionPlaceableBVHEntries);
    this.collisionPlaceablesDirty = false;
  }

  getCollisionPlaceablesForBox(box: Box3, out: Placeable[] = this.collisionPlaceablesScratch): Placeable[] {
    out.length = 0;
    if(this.collisionPlaceablesDirty){
      this.rebuildCollisionPlaceables();
    }

    this.collisionPlaceableBVH.query(box, out);
    for(let i = 0, len = this.collisionPlaceablesDynamic.length; i < len; i++){
      const placeable = this.collisionPlaceablesDynamic[i];
      if(!placeable?.box || !placeable?.model?.visible) continue;
      if(placeable.collisionBoundsDirty || placeable.collisionMatrixDirty || !placeable.isStatic?.()){
        placeable.computeBoundingBox?.();
      }
      if(placeable.box.intersectsBox(box)){
        out.push(placeable);
      }
    }
    return out;
  }

  getVisisbleNeighbors(){  }

  /** Rooms animate where they are drawn: the area view runs their loops, emitters and script clip. */
  update(_delta: number = 0){}

  /**
   * PlayRoomAnimation: play `scriptloopNN` on the room model.
   * Retail plays it as an overlay with no fire-and-forget bit, so the clip
   * wraps forever and holds its pose (e.g. the Ebon Hawk window backdrop)
   * alongside the room's animloops. The area view plays it from scriptAnimations.
   * @returns false when the room has no model or no such clip
   */
  playScriptAnimation(index: number): boolean {
    if(!this.model){
      return false;
    }
    const n = index & 0xffff;
    const name = 'scriptloop' + (n < 10 ? '0' + n : String(n));
    if(!this.model.getAnimation(name)){
      return false;
    }
    this.scriptAnimation = name;
    const others = GameState.GameKey == GameEngineType.TSL ? [] : (this.scriptAnimations ?? []).filter((clip) => clip !== name);
    this.scriptAnimations = [...others, name].slice(-MAX_SCRIPT_ANIMATIONS);
    return true;
  }

  show(showLinkedRooms = false){
    if(this.model){
      this.model.visible = true;
      this.model.userData.visActive = true;
    }


    if(showLinkedRooms){
      const linkedRooms = this.linkedRoomsArray;
      for(let i = 0, rLen = linkedRooms.length; i < rLen; i++){
        const room = linkedRooms[i];
        if(typeof room.model === 'object'){
          room.model.visible = true;
          room.model.userData.visActive = true;
        }
      }
    }

    for(let i = 0, sLen = this.sounds.length; i < sLen; i++){
      this.sounds[i].audioEmitter.setDisabled(false);
    }
  }

  hide(hideLinkedRooms = false){
    if(this.model){
      this.model.visible = false;
      this.model.userData.visActive = false;
    }


    if(hideLinkedRooms){
      const linkedRooms = this.linkedRoomsArray;
      for(let i = 0, rLen = linkedRooms.length; i < rLen; i++){
        if(typeof linkedRooms[i].model != 'object'){
          continue;
        }
        linkedRooms[i].model.visible = false;
        linkedRooms[i].model.userData.visActive = false;
      }
    }

    for(let i = 0, sLen = this.sounds.length; i < sLen; i++){
      this.sounds[i].audioEmitter.setDisabled(true);
    }
  }

  /**
   * Link the rooms
   * @param rooms - The rooms to link
   */
  linkRooms(){
    for(let i = 0, iLen = this.linkedRoomData.length; i < iLen; i++){
      const room = this.area.visObject.getRoomByName(this.linkedRoomData[i].name);
      if(!room){
        console.warn('AreaRoom.linkRooms: Linked room not found', this.linkedRoomData[i].name);
        continue;
      }
      // The VIS host is this area, so its rooms are AreaRooms.
      this.addLinkedRoom(room as unknown as AreaRoom);
    }
  }

  addLinkedRoom(room: AreaRoom){
    this.linkedRooms.set(room.roomName, room);
    if(this.linkedRoomsArray.indexOf(room) >= 0) return;
    this.linkedRoomsArray.push(room);
  }

  removeLinkedRoom(room: AreaRoom){
    this.linkedRooms.delete(room.roomName);
    const index = this.linkedRoomsArray.indexOf(room);
    if(index >= 0){
      this.linkedRoomsArray.splice(index, 1);
    }
  }

  async loadModel(): Promise<AreaRoomModel> {
    //Check if the room name is NULL
    if(Utility.is2daNULL(this.roomName)){
      return this.model;
    }

    //Load the model
    const roomFile = await MDLLoader.loader.load(this.roomName);
    if(!roomFile){
      return this.model;
    }

    //Remove the old model
    const previous = this.model;
    previous?.removeFromParent();

    this.model = new AreaRoomModel(roomFile, this.box);
    // A reload (e.g. a texture quality change) keeps the room's VIS state: VIS
    // only runs again when the player changes room, and the frustum cull hides
    // rooms VIS hasn't marked active.
    if(previous){
      this.model.visible = previous.visible;
      this.model.userData.visActive = previous.userData.visActive;
    }
    this.model.userData.gameObject = this;
    this.container.add(this.model);
    this.model.computeWorldBounds(this.box);
    this.model.computeObjectBounds(this.objectBox);

    //Load the walkmesh
    try{
      if(!(this.collisionManager.walkmesh instanceof OdysseyWalkMesh)){
        const wok = await this.loadWalkmesh(this.roomName);
        if(wok){
          this.collisionManager.setWalkmesh(wok);
        }
      }
      this.seedBoxFromWalkmesh();
    }catch(e){
      console.error(e);
    }

    // The room container stays put after load.
    freezeWorldContainer(this.container);


    return this.model;
  }

  async loadWalkmesh(resRef = ''): Promise<OdysseyWalkMesh> {
    try {
      const buffer = await ResourceLoader.loadResource(ResourceTypes['wok'], resRef);
      const wok = new OdysseyWalkMesh(new BinaryReader(buffer));
      wok.name = resRef;
      wok.gameObject = this;
      if(this.model) this.model.wok = wok;
      return wok;
    }catch(e){
      console.error(e);
    }
  }

  /**
   * When setFromObject leaves room.box empty (common while the mesh is hidden),
   * copy the walkmesh world AABB so frustum cull / containment have real bounds.
   */
  seedBoxFromWalkmesh(): void {
    const wokBox = this.collisionManager?.walkmesh?.box;
    if(!wokBox || wokBox.isEmpty()){ return; }
    if(!this.box || this.box.isEmpty()){
      this.box.copy(wokBox);
    }
  }

  computeBoundingBox(force: boolean = false){
    if(this.container){
      this.container.updateMatrixWorld(force);
    }

    if(this.model){
      this.model.computeWorldBounds(this.box);
      this.model.computeObjectBounds(this.objectBox);
    }

    if(this.box?.isEmpty?.()){
      this.seedBoxFromWalkmesh();
    }
    return this.box;
  }

  containsPoint2d(point: any){

    if(!this.model)
      return false;

    return point.x < this.model.box.min.x || point.x > this.model.box.max.x ||
      point.y < this.model.box.min.y || point.y > this.model.box.max.y ? false : true;
  }

  containsPoint3d(point: any){

    if(!this.model)
      return false;

    return point.x < this.model.box.min.x || point.x > this.model.box.max.x ||
      point.y < this.model.box.min.y || point.y > this.model.box.max.y ||
      point.z < this.model.box.min.z || point.z > this.model.box.max.z ? false : true;
  }

  /**
   * @deprecated Room-local attach shim — prefer findWalkableAttachmentAt + applyWalkableAttachment.
   * No new callers.
   */
  findWalkableFace( object?: GameObject ) : OdysseyFace3 | undefined {
    if(BitWise.InstanceOf(object?.objectType, GameObjectType.GameObject) && this.collisionManager.walkmesh){
      for(let j = 0, jl = this.collisionManager.walkmesh.walkableFaces.length; j < jl; j++){
        const face = this.collisionManager.walkmesh.walkableFaces[j];
        // 2D test matches pathfinding (isPointWalkable); 3D containsPoint fails when Z is off-plane after combat.
        if(face.pointInFace2d(object.position)){
          object.collisionManager.groundFace = face;
          object.collisionManager.lastGroundFace = object.collisionManager.groundFace;
          object.collisionManager.surfaceId = object.collisionManager.groundFace.walkIndex;
          object.attachToRoom(this);

          face.triangle.closestPointToPoint(object.position, object.collisionManager.wm_c_point);
          object.position.z = object.collisionManager.wm_c_point.z + .005;
          return face;
        }
      }
    }
    return undefined;
  }

  destroy(): void {
    this.soundingParts?.destroy();
    this.soundingParts = undefined;

    try{
      this.container?.removeFromParent();
    }catch(e){}

    if(this.model){
      this.model.removeFromParent();
      this.model = undefined;
    }

    if(this.collisionManager?.walkmesh){
      this.collisionManager.walkmesh.dispose();
      this.collisionManager.setWalkmesh(undefined);
    }


    this.area = undefined;
  }

}
