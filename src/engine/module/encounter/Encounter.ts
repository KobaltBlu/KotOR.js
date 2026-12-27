import { Vector3 } from "@math";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { DebugDraw, DebugDrawChannel } from "@engine/debug/DebugDraw";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";
import { getDefaultRuntimeContext } from "@engine/runtime/context";
import { NWScriptEvent } from "@engine/nwscript/events";
import { GFFObject } from "@core/resource/GFFObject";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { ConfigClient } from "@core/filesystem/ConfigClient";
import { ResourceLoader } from "@engine/loaders";
// import { GameObjectManager, PartyManager, FactionManager } from "@engine/managers";
import { GameObjectConstant } from "@core/enums/module/GameObjectConstant";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { GameObject } from "@engine/module/game-object/GameObject";
import { EncounterCreatureEntry } from "@engine/module/encounter/EncounterCreatureEntry";
import { EncounterSpawnPointEntry } from "@engine/module/encounter/EncounterSpawnPointEntry";
import { EncounterSpawnEntry } from "@engine/module/encounter/EncounterSpawnEntry";
import {
  buildK1Wave,
  buildTSLWave,
  cheapestPoints,
  pointsFromChallengeRating,
  sortByChallengeRating,
  type WavePick,
} from "@engine/module/encounter/encounterWaves";
import { ScriptHook } from "@core/enums/module/ScriptHook";
import type { Creature } from "@engine/module/creature/Creature";
import { findHiddenWalkLocation, findOpenWalkLocation } from "@engine/pathfinding/openWalkLocation";
import { GameObjectLoadPipeline } from "@engine/module/serialization/GameObjectLoadPipeline";
import { encounterSerializer } from "@engine/module/serialization/EncounterSerializer";
import {
  EncounterPolicy,
  PersistentZoneOccupancy,
  containsXYAabb,
  containsXYPolygon,
  crossesXYPolygon,
  type XYPoint,
} from "@engine/module/occupancy";

const isTSL = (): boolean => GameState.GameKey === GameEngineType.TSL;

/** Half-width of the square around the creature that set the encounter off. */
const STRENGTH_RANGE = 30.0;

function fractionalMins(): number[] | undefined {
  const table = GameState.TwoDAManager?.datatables?.get('fractionalcr');
  if(!table) return undefined;
  return Object.values(table.rows as Record<string, any>)
    .map((row) => parseFloat(String(row?.min ?? '')))
    .filter((min) => Number.isFinite(min));
}

function calculatePointsFromCR(challengeRating: number): number {
  return pointsFromChallengeRating(challengeRating, fractionalMins());
}

/** Every creature in the encounter's area, the party included. */
function creaturesInArea(encounter: Encounter): Creature[] {
  const area = encounter.area || GameState.module?.area;
  return Array.from(new Set<Creature>([
    ...(area?.creatures ?? []),
    ...((GameState.PartyManager?.party ?? []) as Creature[]),
  ])).filter(Boolean);
}

/** Living creatures that are hostile to the encounter can set it off. */
function canSetOff(encounter: Encounter, creature: Creature): boolean {
  return !creature.isDead() && creature.isHostile(encounter);
}

/**
 * Whether somebody who may start the encounter stands inside it. The creature
 * that just entered counts even when it has already left the outline.
 */
function hasEntrant(encounter: Encounter, entering?: GameObject): boolean {
  return creaturesInArea(encounter).some((creature) => {
    if(!canSetOff(encounter, creature)) return false;
    if(creature !== entering && !encounter.containsPoint(creature.position)) return false;
    return !encounter.playerOnly || !!creature.isPC || creature.isPartyMember();
  });
}

/**
 * K1: strength of the living creatures hostile to the encounter within a
 * square around the one that entered last, party included. Everyone but the
 * player character counts at half their level.
 */
function tallyEnemyRadiusPoints(encounter: Encounter): number {
  const last = encounter.getLastEntered();
  if(!last) return 0;

  let points = 0;
  for(const creature of creaturesInArea(encounter)){
    if(Math.abs(creature.position.x - last.position.x) > STRENGTH_RANGE) continue;
    if(Math.abs(creature.position.y - last.position.y) > STRENGTH_RANGE) continue;
    if(!canSetOff(encounter, creature)) continue;
    const level = creature.getTotalClassLevel();
    points += calculatePointsFromCR(creature.isPC ? level : Math.floor(level / 2));
  }
  return points;
}

/** K1: adds the points for this wave to the ones the encounter holds. */
function calculateSpawnPool(encounter: Encounter){
  encounter.areaPoints = tallyEnemyRadiusPoints(encounter);
  if(!encounter.areaPoints) return;

  const strength = Math.trunc(Math.log(encounter.areaPoints * 0.25) / Math.log(1.5) + 0.5);
  encounter.spawnPoolRecovered += calculatePointsFromCR(strength + encounter.difficulty - 1);
}

function buildSpawnList(encounter: Encounter){
  let wave: WavePick[];
  if(isTSL()){
    wave = buildTSLWave(encounter.creatureList, encounter.recCreatures, encounter.maxCreatures);
  }else{
    const mins = fractionalMins();
    wave = buildK1Wave({
      creatures: encounter.creatureList,
      points: encounter.spawnPoolRecovered,
      pointsInUse: encounter.spawnPoolActive,
      recCreatures: encounter.recCreatures,
      maxCreatures: encounter.maxCreatures,
      numberSpawned: encounter.numberSpawned,
      fractionalMins: mins,
    });
    if(encounter.spawnPoolRecovered < cheapestPoints(encounter.creatureList, mins)){
      encounter.spawnPoolRecovered = 0;
    }
  }

  for(const { resref, cr } of wave){
    const entry = new EncounterSpawnEntry();
    entry.spawnResref = resref;
    entry.spawnCR = cr;
    encounter.spawnList.push(entry);
  }
  if(encounter.spawnPointList.length){
    encounter.spawnsPerPoint = Math.floor(encounter.spawnList.length / encounter.spawnPointList.length);
  }
}

/**
 * Starts a wave when the encounter is on, has none out, and somebody hostile
 * to it stands inside.
 */
function spawnIfAppropriate(encounter: Encounter, entering?: GameObject){
  if(!encounter.active || encounter.started === 1) return;
  if(!hasEntrant(encounter, entering)) return;

  if(!isTSL()){
    calculateSpawnPool(encounter);
    if(!(encounter.spawnPoolRecovered > 0)) return;
  }
  buildSpawnList(encounter);
  encounter.started = 1;
}

const NONVISIBLE_SENTINEL = -1;

/** K1 uses the point farthest from the creature that set the encounter off. */
function farthestSpawnPoint(encounter: Encounter, from: Vector3): EncounterSpawnPointEntry {
  const points = encounter.spawnPointList;
  let best = points[0];
  let bestDistance = 0;
  for(const point of points){
    const distance = point.position.distanceTo(from);
    if(distance > bestDistance){
      bestDistance = distance;
      best = point;
    }
  }
  return best;
}

/** TSL shares a wave out over the points, moving on after each one's share. */
function nextSpawnPoint(encounter: Encounter): EncounterSpawnPointEntry {
  const points = encounter.spawnPointList;
  if(!encounter.spawnsPerPoint){
    encounter.spawnsPerPoint = Math.floor(encounter.spawnList.length / points.length);
  }
  if(encounter.spawnsAtPoint === encounter.spawnsPerPoint){
    encounter.spawnPointIndex = (encounter.spawnPointIndex + 1) % points.length;
    encounter.spawnsAtPoint = 0;
  }
  encounter.spawnsAtPoint++;
  return points[encounter.spawnPointIndex];
}

/**
 * Where the next creature of the wave appears.
 * @returns undefined when no spot was found; the spawn is tried again next tick.
 */
function pickSpawnPosition(
  encounter: Encounter,
  owner?: Creature
): { pos: Vector3; facing?: number } | undefined {
  const area = encounter.area || GameState.module?.area;
  const last = encounter.getLastEntered();
  const result: { pos: Vector3; facing?: number } = { pos: encounter.position.clone() };
  const scratch = new Vector3();

  if(encounter.spawnPointList.length && last){
    const point = isTSL() ? nextSpawnPoint(encounter) : farthestSpawnPoint(encounter, last.position);
    // A point's orientation runs clockwise from north, a creature's facing counterclockwise.
    result.facing = -point.orientation;
    result.pos.copy(point.position);
    if(!area) return result;
    if(findOpenWalkLocation(area, point.position, scratch, { radius: 20, owner })){
      result.pos.copy(scratch);
      return result;
    }
  }

  if(area){
    if(findHiddenWalkLocation(area, encounter.position, scratch, { radius: 40, owner })){
      result.pos.copy(scratch);
      return result;
    }
    if(
      scratch.x === NONVISIBLE_SENTINEL &&
      scratch.y === NONVISIBLE_SENTINEL &&
      scratch.z === NONVISIBLE_SENTINEL
    ){
      return undefined;
    }
    result.pos.copy(scratch);
  }

  return result;
}

/**
 * Spawns the first creature waiting in the queue (one per AI tick).
 */
function spawnCreatureFromSpawnList(encounter: Encounter): Creature | undefined {
  if(!encounter.spawnList?.length) return undefined;
  const area = encounter.area || GameState.module?.area;
  if(!area) return undefined;

  const entry = encounter.spawnList[0];
  const resref = (entry.spawnResref || '').toLowerCase().replace(/\.utc$/i, '');
  if(!resref){
    encounter.spawnList.shift();
    return undefined;
  }

  if(!entry.creature){
    const buffer = ResourceLoader.loadCachedResource(ResourceTypes['utc'], resref);
    if(!buffer){
      console.warn('Encounter spawn: failed to load', resref);
      encounter.spawnList.shift();
      return undefined;
    }
    entry.creature = new GameState.Module.Area.Creature(new GFFObject(buffer));
    entry.creature.load();
  }
  const creature = entry.creature;

  const placement = pickSpawnPosition(encounter, creature);
  if(!placement){
    // Until there is room for it the creature isn't in the world, so no script may find it.
    GameState.GameObjectManager.RemoveObject(creature);
    return undefined;
  }
  GameState.GameObjectManager.RegisterObject(creature);
  const { pos, facing } = placement;
  creature.clearAllActions?.();
  creature.position.copy(pos);
  if(facing !== undefined) creature.setFacing?.(facing, true);
  creature.isPC = 0;

  encounter.registerSpawnedCreature(creature);
  encounter.spawnList.shift();

  area.attachObject(creature);
  void creature.loadModel?.().then((model: GpuOdysseyModel) => {
    if(!model) return;
    model.userData.gameObject = creature;
    model.hasCollision = true;
    model.name = creature.getTag?.() || model.name;
    GameState.group?.creatures?.add(creature.container);
    creature.getCurrentRoom?.();
    creature.onSpawn?.();
  });

  return creature;
}

/**
* Encounter class.
*
* Class representing an encounter found in module areas.
*
* KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
*
* @file Encounter.ts
* @author KobaltBlu <https://github.com/KobaltBlu>
* @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
* @memberof KotOR
*/
export class Encounter extends GameObject {
  static calculatePointsFromCR = calculatePointsFromCR;
  static tallyEnemyRadiusPoints = tallyEnemyRadiusPoints;
  static calculateSpawnPool = calculateSpawnPool;
  static buildSpawnList = buildSpawnList;
  static spawnIfAppropriate = spawnIfAppropriate;
  static pickSpawnPosition = pickSpawnPosition;
  static spawnCreatureFromSpawnList = spawnCreatureFromSpawnList;

  private occupancy: PersistentZoneOccupancy<GameObject>;
  private occupancyPolicy: EncounterPolicy;
  creatureList: EncounterCreatureEntry[];
  spawnPointList: EncounterSpawnPointEntry[];
  spawnList: EncounterSpawnEntry[];
  active: number;
  difficulty: number;
  difficultyIndex: number;
  maxCreatures: number;
  playerOnly: number;
  recCreatures: number;
  reset: number;
  resetTime: number;
  spawnOption: number;
  started: number;
  objectsInsideIdx: number;
  lastObjectEntered: any;
  lastObjectExited: any;
  triggered: boolean;
  areaPoints: number = 0;
  paletteId: any;
  respawns: any;
  numberSpawned: number;
  heartbeatDay: any;
  heartbeatTime: any;
  lastSpawnDay: any;
  lastSpawnTime: any;
  lastEntered: GameObject | undefined;
  lastLeft: GameObject | undefined;
  /** Saved ids, used until the encounter is entered or left again. */
  lastEnteredId: number = GameObjectConstant.OBJECT_INVALID;
  lastLeftId: number = GameObjectConstant.OBJECT_INVALID;
  exhausted: any;
  currentSpawns: any;
  customScriptId: any;
  areaListMaxSize: any;
  /** K1: points tied up in creatures that are out. */
  spawnPoolActive: number;
  /** K1: points left for the next wave. */
  spawnPoolRecovered: number = 0;
  /** TSL: how many creatures each spawn point gets, and where the wave is at. */
  spawnsPerPoint: number = 0;
  spawnsAtPoint: number = 0;
  spawnPointIndex: number = 0;

  constructor ( gff = new GFFObject() ) {
    super(gff);
    this.objectType |= GameObjectType.Encounter;
    this.template = gff;
    this.vertices = []; 

    this.creatureList = [];

    this.spawnPointList = [];  

    this.spawnList = [];

    this.active = 1; //0: Inactive | 1: Active
    this.difficulty = 0; //VALUE of the encdifficulty.2da row that DifficultyIndex points to
    this.difficultyIndex = -1; //Index into encdifficulty.2da
    this.factionId = 1; //Only spawns when entered by creatures hostile to this faction
    this.localizedName = undefined;
    this.maxCreatures = 8; //Maximum number of creatures this encounter can spawn; 1-8
    this.playerOnly = 0; //0: Any Creature | 1: Only Player ; Can Trigger
    this.recCreatures = 2; //Recommended number of creatures; 1-8
    this.reset = 0; //0: No Respawn | 1: Respawn
    this.resetTime = 60; //Seconds before encounter respawns
    this.spawnOption = 0; //0: Continuous Spawn | 1: Single-Shot Spawn
    this.started = 0; //0: if there are no creatures currently belonging to the encounter. | 1: if any creatures currently exist that belong to the encounter.
    this.numberSpawned = 0;
    this.spawnPoolActive = 0;
    this.spawnPoolRecovered = 0;
    this.exhausted = 0;
    this.currentSpawns = 0;
    this.respawns = 0;
    this.lastSpawnDay = 0;
    this.lastSpawnTime = 0;

    this.scripts = {
      onEntered: undefined,
      onExhausted: undefined,
      onExit: undefined,
      onHeartbeat: undefined,
      onUserDefined: undefined
    };

    this.objectsInside = [];
    this.occupancy = new PersistentZoneOccupancy(this.objectsInside);
    this.occupancyPolicy = new EncounterPolicy(
      this,
      (object) => spawnIfAppropriate(this, object)
    );
    this.objectsInsideIdx = 0;
    this.lastObjectEntered = null;
    this.lastObjectExited = null;

  }

  /**
   * AIUpdate — occupancy, spawn reset, spawn queue.
   */
  getName(){
    return this.locStringText(this.localizedName);
  }

  aiUpdate(delta = 0){
    super.aiUpdate(delta);
    if(this.willDestroy || this.destroyed) return;

    this.getCurrentRoom();
    const runtime = getDefaultRuntimeContext();
    
    //Check Module Creatures
    const creatures = runtime.getModule()?.area?.creatures ?? [];
    let creatureLen = creatures.length;
    for(let i = 0; i < creatureLen; i++){
      let creature = creatures[i];
      this.updateObjectInside(creature);
    }

    //Check Party Members
    const party = runtime.getParty?.() ?? [];
    let partyLen = party.length;
    for(let i = 0; i < partyLen; i++){
      let partymember = party[i];
      this.updateObjectInside(partymember);
    }

    // A wave that was built still comes out after the encounter is switched off.
    if(this.spawnList?.length){
      spawnCreatureFromSpawnList(this);
    }

    // A cleared single-shot encounter with Reset set comes back after ResetTime,
    // Respawns times (-1: always). It waits for somebody to be inside.
    if(
      this.spawnOption === 1 &&
      this.reset === 1 &&
      this.lastSpawnDay &&
      this.lastSpawnTime
    ){
      const tm = GameState.module?.timeManager;
      if(tm){
        const elapsed = tm.getMilisecondsElapsed(this.lastSpawnDay, this.lastSpawnTime);
        if(elapsed >= (this.resetTime | 0) * 1000){
          const maxSpawns = this.respawns | 0;
          const current = this.currentSpawns | 0;
          if(current < maxSpawns || maxSpawns === -1){
            this.currentSpawns = current + 1;
            this.lastSpawnDay = 0;
            this.lastSpawnTime = 0;
            this.setActive(1);
            this.spawnPoolRecovered = 0;
            this.spawnPoolActive = 0;
          }
        }
      }
    }

    // Orders wait while the encounter is switched off.
    if(this.active){
      this.action = this.actionQueue[0];
      this.actionQueue.process(delta);
    }

    DebugDraw.setVisible(this.debugDrawId, !!ConfigClient.get('Game.debug.trigger_geometry_show'));

  }

  update(delta = 0){
    // Visual/client pass — occupancy/spawn logic lives in aiUpdate
    super.update(delta);
  }

  isCrossedBy(from: XYPoint, to: XYPoint): boolean {
    return crossesXYPolygon(from, to, this.vertices);
  }

  /** Walked over within one step, ending on the side it came from. */
  onCrossed(object: GameObject, isInside: boolean){
    if(isInside) this.occupancyPolicy.onExit(object);
    this.occupancyPolicy.onEnter(object);
    if(!isInside) this.occupancyPolicy.onExit(object);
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

  isInsideBoundingBox(object: GameObject): boolean {
    return containsXYAabb(object.position, this.box.min, this.box.max);
  }

  /** Whether a point is inside the outline, seen from above. */
  containsPoint(point: { x: number; y: number }): boolean {
    return containsXYPolygon(point, this.vertices);
  }

  /** The creature that entered last, looked up by its saved id after a load. */
  getLastEntered(): GameObject | undefined {
    return this.lastEntered ?? getDefaultRuntimeContext().getById(this.lastEnteredId);
  }

  /** Switching an encounter on starts it at once if somebody is inside. */
  setActive(active: number){
    this.active = active;
    if(active) spawnIfAppropriate(this);
  }

  /** @param index row of encdifficulty.2da; unknown rows change nothing. */
  setDifficulty(index: number){
    const row = GameState.SWRuleSet?.encounterDifficulties?.[index];
    if(row) this.difficulty = Math.trunc(row.value);
  }

  updateObjectInside(object: GameObject): void {
    this.occupancy.applyTransition(
      object,
      this.containsPoint(object.position),
      this.occupancyPolicy
    );
  }

  onEnter(object: GameObject){
    this.lastEnteringObject = object;
    const nwscript = this.scripts[ScriptHook.EncounterOnEntered];
    if(!nwscript){ return; }
    nwscript.enteringObject = object;
    nwscript.run(this, 0);
  }

  onExit(object: GameObject){
    this.lastExitingObject = object;
    const nwscript = this.scripts[ScriptHook.EncounterOnExit];
    if(!nwscript){ return; }
    nwscript.exitingObject = object;
    nwscript.run(this, 0);
  }

  override triggerHeartbeat(){
    if(!this.active || !this.canProcessHeartbeat()){ return; }
    const onHeartbeat = this.scripts[ScriptHook.EncounterOnHeartbeat];
    if(!onHeartbeat){ return; }
    onHeartbeat.run(this);
  }

  override triggerUserDefinedEvent(event: NWScriptEvent){
    this.runUserDefinedScript(event, this.scripts[ScriptHook.EncounterOnUserDefined]);
  }

  onExhausted(){
    const nwscript = this.scripts[ScriptHook.EncounterOnExhausted];
    if(!nwscript){ return; }
    nwscript.run(this, 0);
  }

  /**
   * Mark a creature as spawned from this encounter. Neither game charges it
   * to the point pool.
   */
  registerSpawnedCreature(creature: Creature){
    if(!creature) return;
    creature.encounterObjectId = this.id;
    creature.encounterUnlinked = false;
    this.numberSpawned++;
  }

  /**
   * A creature of this encounter died or left.
   * @param challengeRating creature CR
   * @param fromDestroySelf 1 = it removed itself (K1 gives its points back);
   * 0 = it died, and the last one to die clears the encounter
   */
  removeFromActiveCreatureCount(challengeRating: number, fromDestroySelf: number = 0){
    let spawned = this.numberSpawned || 0;
    if(spawned <= 0) return;

    spawned -= 1;
    this.numberSpawned = spawned;

    if(!isTSL()){
      const points = calculatePointsFromCR(challengeRating);
      this.spawnPoolActive = Math.max(0, this.spawnPoolActive - points);
      if(fromDestroySelf === 1) this.spawnPoolRecovered += points;
    }
    if(fromDestroySelf === 1) return;

    if(spawned === 0){
      for(const creature of this.creatureList){
        creature.spawnedOnce = false;
      }
      this.active = 0;
      this.started = 0;
      if(this.reset === 1){
        // Both games read a day of 0 as "no stamp", so nothing repeats on the first day.
        const tm = GameState.module?.timeManager;
        this.lastSpawnDay = tm?.pauseDay ?? 0;
        this.lastSpawnTime = tm?.pauseTime ?? 0;
      }
      // Runs on an encounter that is already off, so the script can switch it back on.
      this.onExhausted();
    }
  }

  load(){
    this.seedResRefsFromTemplate();
    if(this.getTemplateResRef()){
      const merged = GameObjectLoadPipeline.mergeBlueprint(this.template, {
        refField: 'TemplateResRef',
        resourceKey: 'ute',
        runtimeResRef: this.getTemplateResRef(),
      });
      if(!merged){
        console.error('Failed to load Encounter template');
      }
      if(this.template instanceof GFFObject){
        this.initProperties();
        this.loadScripts();
        try{ this.buildGeometry(); }catch(e){console.error(e)}
      }
    }else{
      //We already have the template (From SAVEGAME)
      this.initProperties();
      this.loadScripts();
      try{ this.buildGeometry(); }catch(e){console.error(e)}
    }
  }

  /** Id of this encounter's polygon in {@link DebugDraw}. */
  readonly debugDrawId = DebugDraw.newId('encounter');

  /** {@link vertices} are in world space; the box spans ±100 in z. */
  buildGeometry(){
    this.box.setFromPoints(this.vertices);
    this.box.min.z -= 100;
    this.box.max.z += 100;

    DebugDraw.polygon(this.debugDrawId, DebugDrawChannel.TRIGGERS, this.vertices, 0xFFFFFF, 1, { visible: false });
  }

  /**
   * Encounter bounds come from the polygon, not from a model under the
   * container, so the generic mesh-based refresh would leave the box empty.
   */
  computeBoundingBox(force: boolean = false){
    if(force || this.collisionBoundsDirty || this.collisionMatrixDirty){
      this.box.setFromPoints(this.vertices);
      this.box.min.z -= 100;
      this.box.max.z += 100;
      this.collisionBoundsDirty = false;
      this.collisionMatrixDirty = false;
    }
    return this.box;
  }

  loadScripts(){
    const scriptKeys = [
      ScriptHook.EncounterOnEntered,
      ScriptHook.EncounterOnExhausted,
      ScriptHook.EncounterOnExit,
      ScriptHook.EncounterOnHeartbeat,
      ScriptHook.EncounterOnUserDefined,
    ];

    this.hydrateScriptResRefsFromTemplate(scriptKeys);
    this.bindScriptsFromResRefs(scriptKeys, 'Encounter.loadScripts');
  }

  initProperties(){
    const needsRegister = !this.initialized;
    const runtime = getDefaultRuntimeContext();
    encounterSerializer.deserialize(this, this.template, runtime.toDeserializeContext());
    this.setDifficulty(this.difficultyIndex);
    sortByChallengeRating(this.creatureList);
    this.faction = GameState.FactionManager.factions.get(this.factionId);
    if(needsRegister){
      runtime.register(this);
    }
    this.initialized = true;
  }

  destroy(): void {
    super.destroy();
    DebugDraw.remove(this.debugDrawId);
  }

  save(){
    const gff = encounterSerializer.serialize(this);
    this.template = gff;
    return gff;
  }

}
