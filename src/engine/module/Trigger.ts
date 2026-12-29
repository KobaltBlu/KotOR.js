import { asksToGoOn, isRemotelyPlayed } from "@engine/multiplayer/multiplayerRole";
import { GameObject } from "@engine/module/game-object/GameObject";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { GFFObject } from "@core/resource/GFFObject";
import { Box3, Matrix4, Vector3 } from "@math";
import { DebugDraw, DebugDrawChannel } from "@engine/debug/DebugDraw";
import { Node } from "@gpu/scene/Node";
import { GameModels } from "@engine/render/gpu/GameModels";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { ModuleTriggerType } from "@core/enums/module/ModuleTriggerType";
import { ConfigClient } from "@core/filesystem/ConfigClient";
import { MDLLoader, ResourceLoader } from "@engine/loaders";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { ModuleDoorAnimState, SignalEventType } from "@core/enums";
import { ScriptHook } from "@core/enums/module/ScriptHook";
import { SkillType } from "@core/enums/nwscript/SkillType";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { isCreature } from "@engine/module/guards/isCreature";
import type { Creature } from "@engine/module/creature/Creature";
import { NWScriptEvent } from "@engine/nwscript/events";
import type { NWScriptInstance } from "@engine/nwscript/NWScriptInstance";
import { enterModuleTransition } from "@engine/module/moduleTransition";
import { getDefaultRuntimeContext } from "@engine/runtime/context";
import { isSafeFromGroundMines } from "@engine/actions/minedObject";
import { GameObjectLoadPipeline } from "@engine/module/serialization/GameObjectLoadPipeline";
import { triggerSerializer } from "@engine/module/serialization/TriggerSerializer";
import {
  PersistentZoneOccupancy,
  TriggerPolicy,
  containsXYAabb,
  containsXYPolygon,
  crossesXYPolygon,
  type XYPoint,
} from "@engine/module/occupancy";
import { FRIENDLY_REPUTATION } from "@engine/actions/minedObject";


const OBJECTS_INSIDE_UPDATE_THRESHOLD = 15; // 15 frame ticks

/** ranges.2da row with how close (3D, metres) a creature must be to a trap trigger's position to set it off. */
const TRAP_RADIUS_ROW = 17;
/** Used when ranges.2da has no such row. */
const TRAP_RADIUS_FALLBACK = 1.0;

export function getTrapTriggerRadius(): number {
  const radius = Number(GameState.SWRuleSet?.ranges?.[TRAP_RADIUS_ROW]?.primaryRange);
  return radius > 0 ? radius : TRAP_RADIUS_FALLBACK;
}

/**
* Trigger class.
*
* Class representing a trigger object found in modules areas.
*
* KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
*
* @file Trigger.ts
* @author KobaltBlu <https://github.com/KobaltBlu>
* @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
* @memberof KotOR
*/
export class Trigger extends GameObject {
  private occupancy: PersistentZoneOccupancy<GameObject>;
  private occupancyPolicy: TriggerPolicy;
  objectsInsideIdx: number;
  lastObjectEntered: GameObject;
  lastObjectExited: GameObject;
  triggered: boolean;

  trapModel: GpuOdysseyModel;
  trapAnimationState: ModuleDoorAnimState = ModuleDoorAnimState.DEFAULT;
  trapName: string = '';

  reticleNode: Node = new Node();
  trapModelResRef: string;
  trapExplosionSound: string;
  trapTriggered: boolean;
  trapResRef: string;
  declare type: ModuleTriggerType;

  constructor ( gff = new GFFObject() ) {
    super(gff);
    this.objectType |= GameObjectType.Trigger;

    this.template = gff;
    this.objectsInside = [];
    this.occupancy = new PersistentZoneOccupancy(this.objectsInside);
    this.occupancyPolicy = new TriggerPolicy(this);
    this.objectsInsideIdx = 0;
    this.lastObjectEntered = null;
    this.lastObjectExited = null;

    this.setByPlayerParty = 0;

    this.tag = '';
    this.vertices = [];
    this.box = new Box3();

    this.triggered = false;
    this.highlightHeight = 0.10000000149011612;
    // Defer initProperties until loadTriggers → load (Load* + AddToArea).

    this.container.add(this.reticleNode);
    this.reticleNode.position.z = this.highlightHeight;

  }

  /** A mine is marked on its model, else over the middle of its outline. */
  getReticleNode(){
    return this.trapModel?.lookathook ?? this.reticleNode;
  }

  getName(){
    if(this.type == ModuleTriggerType.TRAP){
      return this.trapName;
    }
    return '';
  }

  /** The name given to it in the editor, which only scripts see. */
  getLocalizedName(): string {
    return this.locStringText(this.localizedName);
  }

  getType(){
    return this.type;
  }

  isDead(){
    return false;
  }

  getCurrentRoom(){
    let _distance = 1000000000;
    const rooms = this.area?.rooms;
    if(!rooms){
      return;
    }
    for(let i = 0; i < rooms.length; i++){
      let room = rooms[i];
      let model = room.model;
      if(model){
        let pos = this.position.clone();
        if(this.boxContainsPoint(pos)){
          let roomCenter = model.box.getCenter(new Vector3()).clone();
          let distance = pos.distanceTo(roomCenter);
          if(distance < _distance){
            _distance = distance;
            this.attachToRoom(room);
          }
        }
      }
    }
  }

  load( onLoad?: Function ){
    // GIT TriggerList entries only carry TemplateResRef + geometry. Seed before
    // choosing the UTT-merge path so new games don't take the savegame branch.
    this.seedResRefsFromTemplate();

    if(this.getTemplateResRef()){
      const merged = GameObjectLoadPipeline.mergeBlueprint(this.template, {
        refField: 'TemplateResRef',
        resourceKey: 'utt',
        runtimeResRef: this.getTemplateResRef(),
        // K1 triggers go by their template's tag, as its doors do.
        blueprintWins: GameState.GameKey === GameEngineType.TSL ? [] : ['Tag'],
      });
      if(!merged){
        console.error('Failed to load Trigger template');
      }
      if(this.template instanceof GFFObject){
        this.initProperties();
        this.loadScripts();
        this.buildGeometry();
        this.initObjectsInside();
        this.loadTrap();
      }
    }else{
      //We already have the template (From SAVEGAME)
      this.initProperties();
      this.loadScripts();
      this.buildGeometry();
      this.initObjectsInside();
      this.loadTrap();
    }
  }

  loadTrap(){
    if(this.type == 2 && this.trapModelResRef && this.trapModelResRef != '***'){
      MDLLoader.loader.load(this.trapModelResRef).then( (trapMDL) => {
        GameModels.create(trapMDL, {
          context: this.context,
          castShadow: false,
          receiveShadow: false,
        }).then( (model: GpuOdysseyModel) => {
          this.trapModel = model;
          this.container.add(model);
          if(this.trapDetected){
            this.trapModel.playAnimation('detect', false);
          }else{
            this.trapModel.playAnimation('default', false);
          }
        });
      });
    }
  }

  /** This mine comes from an area file or a save, not planted just now. */
  trapFromFile: boolean = false;

  /** The mine is going off or shutting down: it is only a visual until that has played. */
  spent: boolean = false;

  /** Blow the mine up: explosion sound and animation, then it is gone. */
  detonate(){
    if(this.spent || this.destroyed) return;
    if(this.isDestroyable === false){
      this.trapTriggered = false;
      return;
    }
    this.spent = true;
    this.trapTriggered = true;
    this.audioEmitter?.playSound(this.trapExplosionSound);
    const explosion = this.trapModel?.playAnimation('activate', false);
    const seconds = explosion?.length ?? 0;
    this.setFadeOutTime(seconds);
    this.setDelayUntilDestroy(seconds);
    this.setWillDestroy(true);
  }

  /** Disarmed or picked up: the mine shuts down, then it is gone. */
  shutDown(){
    if(this.spent || this.destroyed) return;
    this.spent = true;
    this.noFadeOnDestroy = true;
    this.setDelayUntilDestroy(this.trapModel?.playAnimation('deactivate', false)?.length ?? 0);
    this.setWillDestroy(true);
  }

  /** Id of this trigger's polygon in {@link DebugDraw}. */
  readonly debugDrawId = DebugDraw.newId('trigger');

  /**
   * Vertices are local to the trigger. The box is their bounds under the
   * container's current world matrix, stretched vertically so creatures on
   * any floor height inside the footprint count.
   */
  private computePolygonBounds(){
    this.box.setFromPoints(this.vertices);
    this.worldVertices = [];
    if(!this.box.isEmpty()){
      this.box.getCenter(this.reticleNode.position);
      this.container.updateMatrixWorld();
      const world = this.container.matrixWorld as unknown as Matrix4;
      this.box.applyMatrix4(world);
      for(let i = 0; i < this.vertices.length; i++){
        this.worldVertices.push(new Vector3().copy(this.vertices[i]).applyMatrix4(world));
      }
    }
    this.box.min.z -= 100;
    this.box.max.z += 100;
  }

  /** The polygon in world space, filled with the bounds. */
  worldVertices: Vector3[] = [];

  /**
   * The point on the polygon's edges closest to `from`, as the game picks a
   * trigger's use point. An edge whose closest point falls before its start
   * uses the start vertex; past its end, the end vertex. A mine is worked on
   * from the edge of the circle that sets it off.
   */
  getNearestPoint(from: Vector3, out: Vector3 = new Vector3()): Vector3 {
    if(this.type == ModuleTriggerType.TRAP){
      out.copy(from).sub(this.position);
      if(out.lengthSq() <= 0.0001) return out.copy(from);
      return out.setLength(getTrapTriggerRadius()).add(this.position);
    }
    const verts = this.worldVertices;
    if(!verts.length){
      return out.copy(this.position);
    }
    let best = Infinity;
    for(let i = 0; i < verts.length; i++){
      const a = verts[i];
      const b = verts[(i + 1) % verts.length];
      const ex = b.x - a.x, ey = b.y - a.y, ez = b.z - a.z;
      const lenSq = ex * ex + ey * ey + ez * ez;
      const t = lenSq > 0
        ? ((from.x - a.x) * ex + (from.y - a.y) * ey + (from.z - a.z) * ez) / lenSq
        : 0;
      const s = t > 1 ? 1 : (t < 0 ? 0 : t);
      const px = a.x + ex * s, py = a.y + ey * s, pz = a.z + ez * s;
      const dx = from.x - px, dy = from.y - py, dz = from.z - pz;
      const d = dx * dx + dy * dy + dz * dz;
      if(d < best){
        best = d;
        out.set(px, py, pz);
      }
    }
    return out;
  }

  /**
   * Trigger bounds come from the polygon, not from a model under the
   * container, so the generic mesh-based refresh would leave the box empty.
   */
  computeBoundingBox(force: boolean = false){
    if(force || this.collisionBoundsDirty || this.collisionMatrixDirty){
      this.computePolygonBounds();
      this.collisionBoundsDirty = false;
      this.collisionMatrixDirty = false;
    }
    return this.box;
  }

  buildGeometry(){
    let color = 0xFFFFFF;
    switch(this.getType()){
      case ModuleTriggerType.GENERIC:
        color = 0xFF0000;
      break;
      case ModuleTriggerType.TRANSITION:
        color = 0x00FF00;
      break;
      case ModuleTriggerType.TRAP:
        color = 0xFFEB00;
      break;
    }

    this.computePolygonBounds();

    /*
     * Orientation values are wrong in savegames. If rotation is not set they are always placed correctly
     */

    DebugDraw.polygon(this.debugDrawId, DebugDrawChannel.TRIGGERS, this.vertices, color, 1, {
      visible: false,
      matrix: this.container.matrixWorld as unknown as Matrix4,
    });
    GameState.group.triggers.add(this.container);
  }

  detectTrap(detector?: GameObject){
    if(detector){
      this.setTrapDetectedBy(detector);
    }else if(!this.trapDetected){
      this.trapDetected = true;
    }
    this.showTrapState();
  }

  /** The mine lights up once the party knows about it. */
  showTrapState(){
    if(this.trapDetected){
      this.model?.playAnimation?.('detect', false);
    }else{
      this.model?.playAnimation?.('default', false);
    }
  }

  //Some modules have exit triggers that are placed in the same location that the player spawns into
  //This is my way of keeping the player from immediately activating the trigger
  //They will be added to the objectsInside array without triggering the onEnter script
  //If they leave the trigger and then return it will then fire normally
  initObjectsInside(){
    //Check to see if this trigger is linked to another module
    if(this.linkedToModule && this.type == 1){
      //Check Party Members
      const party = getDefaultRuntimeContext().getParty?.() ?? [];
      const partyLen = party.length;
      for(let i = 0; i < partyLen; i++){
        const partymember = party[i];
        const pos = partymember.position;
        if(!this.containsPoint(pos)){ continue; }
        const added = this.addObjectInside(partymember);
        if(!added){ continue; }
        
        partymember.lastTriggerEntered = this;
        this.lastObjectEntered = partymember;
      }
    }else{
      //Check Creatures
      const creatures = this.area?.creatures;
      if(creatures){
        const creatureLen = creatures.length;
        for(let i = 0; i < creatureLen; i++){
          const creature = creatures[i];
          const pos = creature.position;
          if(!this.containsPoint(pos)){ continue; }

          const added = this.addObjectInside(creature);
          if(!added){ continue; }
          creature.lastTriggerEntered = this;
          this.lastObjectEntered = creature;
        }
      }
    }
  }

  /**
   * Whether a point is inside the trigger. Both games treat a trap trigger
   * as a sphere around its position ({@link getTrapTriggerRadius}), whatever
   * its polygon; other triggers test the bounding box first, then the polygon.
   * One drawn as a single line has no inside; it can only be crossed.
   * The polygon test is a standard even-odd test, not the game's own
   * routine, so the game's loading-zone quirk is not reproduced.
   */
  containsPoint(point: { x: number; y: number; z?: number }): boolean {
    if(this.type == ModuleTriggerType.TRAP){
      const dx = point.x - this.position.x;
      const dy = point.y - this.position.y;
      const dz = typeof point.z === 'number' ? point.z - this.position.z : 0;
      const radius = getTrapTriggerRadius();
      return dx * dx + dy * dy + dz * dz <= radius * radius;
    }
    if(!containsXYAabb(point, this.box.min, this.box.max)) return false;
    return containsXYPolygon(point, this.worldVertices);
  }

  isInsideBoundingBox(object: GameObject): boolean {
    return containsXYAabb(object.position, this.box.min, this.box.max);
  }

  isInside(object: GameObject): boolean {
    return this.occupancy.contains(object);
  }

  addObjectInside(object: GameObject): boolean {
    return this.occupancy.add(object);
  }

  removeObjectInside(object: GameObject): boolean {
    return this.occupancy.remove(object);
  }

  isUseable(): boolean {
    return this.type == ModuleTriggerType.TRAP && !this.spent;
  }

  /** Only a character with the Demolitions skill can disable or recover a mine. */
  canBeWorkedOnBy(creature: Creature): boolean {
    return this.type == ModuleTriggerType.TRAP && creature.getCanUseSkill(SkillType.DEMOLITIONS);
  }

  /** A mine that is friendly to the creature, or belongs to its side. */
  isFriendlyMine(creature: GameObject): boolean {
    if(this.setByPlayerParty || this.getReputation(creature) >= FRIENDLY_REPUTATION) return true;
    const faction = isCreature(creature) && creature.isPartyMember() ? 0 : creature.faction?.id;
    return this.faction !== undefined && this.faction.id === faction;
  }

  /** Clicking a mine disables it if it is hostile, and picks it up if it isn't. */
  onClick(callee: GameObject){
    if(!isCreature(callee) || !this.canBeWorkedOnBy(callee)) return;
    const action = this.isHostile(callee)
      ? new GameState.ActionFactory.ActionDisarmMine()
      : new GameState.ActionFactory.ActionRecoverMine();
    action.setParameter(0, ActionParameterType.DWORD, this);
    callee.actionQueue.add(action);
  }

  canTrigger(object: GameObject): boolean {
    return this.isHostile(object) && (!this.triggered || !this.trapOneShot) &&
      !isSafeFromGroundMines(object);
  }

  /**
   * AIUpdate — heartbeat/effects + action queue.
   */
  aiUpdate(delta = 0){
    super.aiUpdate(delta);
    if(this.willDestroy || this.destroyed) return;

    this.action = this.actionQueue[0];
    this.actionQueue.process(delta);
  }

  /**
   * Static — skip walkmesh roomCheck (would snap Z). Room via getCurrentRoom.
   */
  protected updateRoomAttachment(_delta: number = 0){}

  /** A mine is on the side its setter is on now, for as long as the setter exists. */
  private followSetterFaction(){
    const setter = this.trapCreator;
    if(this.type != ModuleTriggerType.TRAP || !isCreature(setter) || setter.destroyed) return;
    const faction = setter.faction?.id ?? setter.factionId;
    if((this.faction?.id ?? this.factionId) !== faction) GameState.FactionManager.moveToFaction(this, faction);
  }

  /** Find a loaded mine's setter again, once every creature is in the area. */
  resolveTrapCreator(){
    if(this.trapCreator || !this.trapCreatorId) return;
    const setter = GameState.GameObjectManager.GetObjectById(this.trapCreatorId);
    if(isCreature(setter)) this.trapCreator = setter;
  }

  update(delta = 0){
    
    super.update(delta);
    // A recovered or disarmed mine finishes its fade-out destroy in the base
    // update; it has no action queue or room left after that.
    if(this.destroyed) return;

    this.followSetterFaction();
    if(!this.room) this.getCurrentRoom();
    try{
      if(!this.room.model?.userData?.visActive)
        return;
    }catch(e){}

    this.action = this.actionQueue[0];
    // Action queue processed in aiUpdate

    if(this.trapModel){
      this.trapModel.update(delta);
      if(this.spent){
        // Its last animation plays out by itself.
      }else if(this.trapDetected && this.trapModel.animationManager.currentAnimation?.name != 'detect'){
        this.trapModel.playAnimation('detect', false);
      }else if(!this.trapDetected && this.trapModel.animationManager.currentAnimation?.name != 'default'){
        this.trapModel.playAnimation('default', false);
      }
    }
    
    //Call the function to update the objectsInside array
    //this.autoUpdateObjectsInside;

    DebugDraw.setVisible(this.debugDrawId, !!ConfigClient.get('Game.debug.trigger_geometry_show'));
  }

  /**
   * Timer for the objectsInside array update
   * If the timer is less than the OBJECTS_INSIDE_UPDATE_THRESHOLD, ignore the update
   */
  #autoObjectsInsideTimer = 0;

  /**
   * Update the objectsInside array
   * @deprecated - use the positionChanged event inside Creature instead
   * @param delta
   * @returns
   */
  autoUpdateObjectsInside(){
    this.#autoObjectsInsideTimer += 1;
    if(this.#autoObjectsInsideTimer < OBJECTS_INSIDE_UPDATE_THRESHOLD){ return; }
    this.#autoObjectsInsideTimer = 0;

    const creaturesToCheck = [
      ...(this.area?.creatures ?? []).filter(object => this.isInsideBoundingBox(object)),
      ...(getDefaultRuntimeContext().getParty?.() ?? [])
        .filter(object => this.isInsideBoundingBox(object))
    ];

    //Check Creatures in Area
    const creatureLen = creaturesToCheck.length;
    for(let i = 0; i < creatureLen; i++){
      const creature = creaturesToCheck[i];
      this.updateObjectInside(creature);
    }
  }

  /**
   * Update the objectsInside array and fire enter/exit for occupancy changes.
   *
   * Generic and transition triggers queue enter behavior for each newly observed
   * occupant. Trap hostility and one-shot checks are applied after membership.
   */
  updateObjectInside(object: GameObject){
    this.occupancy.applyTransition(
      object,
      this.containsPoint(object.position),
      this.occupancyPolicy
    );
  }

  isCrossedBy(from: XYPoint, to: XYPoint): boolean {
    return crossesXYPolygon(from, to, this.worldVertices);
  }

  /**
   * The object walked over the trigger's outline within one step and ended up
   * on the side it came from: in and out again, or out and in again.
   */
  onCrossed(object: GameObject, isInside: boolean){
    if(isInside) this.occupancyPolicy.onExit(object);
    this.occupancyPolicy.onEnter(object);
    if(!isInside) this.occupancyPolicy.onExit(object);
  }

  onEnter(object?: GameObject){
    if(!object || this.spent){ return; }
    console.log('Trigger.onEnter', this.type,  this.getTag());
    const runtime = getDefaultRuntimeContext();
    // A mine only runs its scripts when it goes off.
    if(this.type == ModuleTriggerType.TRAP){
      if(!this.trapTriggered && object.isHostile(this)){
        this.trapTriggered = true;
        console.log('Trigger.onEnter', 'Trap Triggered')
        const event = runtime.createSignalEvent();
        if(!event) return;
        event.setCaller(object);
        event.setObject(this);
        event.setDay(runtime.getPauseDay());
        event.setTime(runtime.getPauseTime());
        event.eventType = SignalEventType.OnTrapTriggered;
        runtime.addEvent(event);
      }
      return;
    }
    if(this.type == ModuleTriggerType.TRANSITION){
      const isPlayed = object == runtime.getCurrentPlayer?.() || isRemotelyPlayed(object);
      if(this.linkedToModule && runtime.getMode() != EngineMode.DIALOG && isPlayed){
        const goOn = () => enterModuleTransition(object, this.linkedToModule, this.linkedTo);
        if(!asksToGoOn(object, this, goOn)) goOn();
      }
      return;
    }

    console.log('Trigger', this.getTag(), 'enter 1')
    const event = runtime.createSignalEvent();
    if(!event) return;
    event.setCaller(object);
    event.setObject(this);
    event.setDay(runtime.getPauseDay());
    event.setTime(runtime.getPauseTime());
    event.eventType = SignalEventType.OnObjectEnter;
    runtime.addEvent(event);
  }

  onExit(object?: GameObject){
    if(!object){ return; }
    console.log('Trigger', this.getTag(), 'exit')
    const runtime = getDefaultRuntimeContext();
    const event = runtime.createSignalEvent();
    if(!event) return;
    event.setCaller(object);
    event.setObject(this);
    event.setDay(runtime.getPauseDay());
    event.setTime(runtime.getPauseTime());
    event.eventType = SignalEventType.OnObjectExit;
    runtime.addEvent(event);
  }

  //---------------//
  // SCRIPT EVENTS
  //---------------//

  override triggerHeartbeat(){
    if(!this.canProcessHeartbeat()){ return; }
    const onHeartbeat = this.scripts[ScriptHook.TriggerOnHeartbeat];
    if(!onHeartbeat){ return; }
    onHeartbeat.run(this);
  }

  override triggerUserDefinedEvent(event: NWScriptEvent){
    this.runUserDefinedScript(event, this.scripts[ScriptHook.TriggerOnUserDefined]);
  }

  override bindTrapTriggeredScript(nwscript: NWScriptInstance): ScriptHook | undefined {
    this.scripts[ScriptHook.TriggerOnTrapTriggered] = nwscript;
    return ScriptHook.TriggerOnTrapTriggered;
  }

  loadScripts(){
    const scriptKeys = [
      ScriptHook.TriggerOnClick,
      ScriptHook.TriggerOnDisarm,
      ScriptHook.TriggerOnTrapTriggered,
      ScriptHook.TriggerOnHeartbeat,
      ScriptHook.TriggerOnEnter,
      ScriptHook.TriggerOnExit,
      ScriptHook.TriggerOnUserDefined,
    ];

    this.hydrateScriptResRefsFromTemplate(scriptKeys);
    this.applyTrapDefaultScript();
    this.bindScriptsFromResRefs(scriptKeys);
  }

  /** A placed mine that names no script of its own runs the one in its traps.2da row. */
  private applyTrapDefaultScript(){
    if(this.type != ModuleTriggerType.TRAP || !this.trapFromFile) return;
    const own = this.scriptResRefs[ScriptHook.TriggerOnTrapTriggered];
    if(own && own.toLowerCase() !== 'default') return;
    const script = getDefaultRuntimeContext().getTrapRow?.(this.trapType)?.trapscript;
    if(script && script !== '****'){
      this.scriptResRefs[ScriptHook.TriggerOnTrapTriggered] = script;
    }
  }

  initProperties(){
    const needsRegister = !this.initialized;
    const runtime = getDefaultRuntimeContext();
    triggerSerializer.deserialize(this, this.template, runtime.toDeserializeContext());

    this.faction = GameState.FactionManager.factions.get(this.factionId);
    if(this.portraitId){
      this.portrait = runtime.getSWRuleSet?.()?.portraits?.[this.portraitId];
    }


    if(needsRegister){
      runtime.register(this);
    }

    if(this.type == ModuleTriggerType.TRAP){
      const trap = runtime.getTrapRow?.(this.trapType);
      if(trap){
        this.trapName = runtime.getStringById?.(trap.name);
        this.trapModelResRef = trap.model;
        this.trapExplosionSound = trap.explosionsound;
        this.trapResRef = trap.resref;
        // The DCs always come from the table; area files and saves carry none the games read.
        if(this.trapFromFile){
          this.trapDetectDC = trap.detectdcmod;
          this.trapDisarmDC = trap.disarmdcmod;
        }
      }
    }
    this.initialized = true;
  }

  destroy(): void {
    super.destroy();
    DebugDraw.remove(this.debugDrawId);

    if(this.trapModel){
      this.trapModel.removeFromParent();
      this.trapModel.dispose();
    }

    if(this.area) this.area.detachObject(this);
  }

  save(){
    const gff = triggerSerializer.serialize(this);
    this.template = gff;
    return gff;
  }

}
