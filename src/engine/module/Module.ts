import { isModArchive, multiplayerArchives } from "@engine/multiplayer/mods/multiplayerMods";
import { isMultiplayerGuest, sharedVisuals } from "@engine/multiplayer/multiplayerRole";
import { Group } from "@gpu/scene/Node";
import { MathUtils } from "@math";
import * as path from "path";
import { isMissingPathError } from "@core/filesystem/GameFileSystem";
import { AudioEmitter } from "@engine/audio/AudioEmitter";
import { GameEffect } from "@engine/effects";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { isCreature } from "@engine/module/guards/isCreature";
import EngineLocation from "@engine/runtime/EngineLocation";
import { GameState } from "@engine/runtime/GameState";
import { CExoLocString } from "@core/resource/CExoLocString";
import { GFFObject } from "@core/resource/GFFObject";
// import { NWScript } from "@engine/nwscript/NWScript";
import { GFFField } from "@core/resource/GFFField";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { ERFObject } from "@core/resource/ERFObject";
import { CurrentGame } from "@engine/save/CurrentGame";
import { SaveLoadAudit } from "@engine/save/SaveLoadAudit";
import { RIMObject } from "@core/resource/RIMObject";
import { GFFStruct } from "@core/resource/GFFStruct";
import { GameEventFactory } from "@engine/events/GameEventFactory";
import { ResourceLoader, TextureLoader } from "@engine/loaders";
import { AudioEngine } from "@engine/audio/AudioEngine";
import { AudioEmitterType } from "@core/enums/audio/AudioEmitterType";
import { AudioPriorityGroup } from "@core/enums/audio/AudioPriorityGroup";
import { IModuleScripts } from "@engine/interface/module/IModuleScripts";
import { IAreaListItem } from "@core/interface/area/IAreaListItem";
import type { GameEvent } from "@engine/events/GameEvent";
import { Area } from "@engine/module/area/Area";
import { Creature } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { ModuleTimeManager } from "@engine/module/ModuleTimeManager";
import { ScriptHook } from "@core/enums/module/ScriptHook";
import { GameObjectConstant } from "@core/enums/module/GameObjectConstant";
import { IPCMessageType } from "@engine/enums/server/ipc/IPCMessageType";
import type { NWScriptInstance } from "@engine/nwscript/NWScriptInstance";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { ScriptVarTable } from "@engine/world/ScriptVarTable";
import { ModuleSaveTable } from "@engine/save/ModuleSaveTable";
import { AIScheduler } from "@engine/runtime/AIScheduler";
import { queueEvent } from "@engine/events/queueEvent";
import { readFloat, readInt, readResRef, readString, readTag } from "@engine/module/serialization/gffFields";
import { getDefaultRuntimeContext } from "@engine/runtime/context";
import type { EffectAreaOfEffect } from "@engine/effects/EffectAreaOfEffect";
import type { EffectLink } from "@engine/effects/EffectLink";
import { ModuleIFOSerializer } from "@engine/module/serialization/ModuleIFOSerializer";
import { EventQueueSerializer } from "@engine/module/serialization/EventQueueSerializer";
import { isLocalBooleanIndex, SwVarTableSerializer } from "@engine/module/serialization/SwVarTableSerializer";

export interface ModuleExpansionEntry {
  name: CExoLocString;
  id: number;
}

export interface ModuleCutSceneEntry {
  name: string;
  id: number;
}

type ModuleScriptKeys = 'Mod_OnAcquirItem'|'Mod_OnActvtItem'|'Mod_OnClientEntr'|'Mod_OnClientLeav'|'Mod_OnHeartbeat'|'Mod_OnModLoad'|'Mod_OnModStart'|'Mod_OnPlrDeath'|'Mod_OnPlrDying'|'Mod_OnPlrLvlUp'|'Mod_OnPlrRest'|'Mod_OnSpawnBtnDn'|'Mod_OnUnAqreItem'|'Mod_OnUsrDefined'|'Mod_OnEquipItem';

const MODULE_SCRIPT_HOOKS: readonly ModuleScriptKeys[] = [
  ScriptHook.ModuleOnPlayerAcquireItem,
  ScriptHook.ModuleOnPlayerActivateItem,
  ScriptHook.ModuleOnPlayerClientEnter,
  ScriptHook.ModuleOnPlayerClientLeave,
  ScriptHook.ModuleOnHeartbeat,
  ScriptHook.ModuleOnLoad,
  ScriptHook.ModuleOnStart,
  ScriptHook.ModuleOnPlayerDeath,
  ScriptHook.ModuleOnPlayerDying,
  ScriptHook.ModuleOnPlayerLevelUp,
  ScriptHook.ModuleOnPlayerRest,
  ScriptHook.ModuleOnSpawnButtonDown,
  ScriptHook.ModuleOnUnAcquireItem,
  ScriptHook.ModuleOnUserDefined,
  ScriptHook.ModuleOnEquipItem,
];

/**
 * Module class.
 *
 * Class representing an ingame module.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file Module.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class Module {

  static Area: typeof Area = Area;

  ifo: GFFObject;

  areaName: string;
  area: Area;
  areas: Area[] = [];
  entryArea: string;
  entryDirectionX: number;
  entryDirectionY: number;
  entryX: number;
  entryY: number;
  entryZ: number;
  
  scripts: { [key: string]: NWScriptInstance };
  scriptResRefs: Map<ModuleScriptKeys, string> = new Map<ModuleScriptKeys, string>();

  timeManager: ModuleTimeManager;
  aiScheduler: AIScheduler;

  archives: (RIMObject|ERFObject)[] = [];
  effects: GameEffect[] = [];
  eventQueue: GameEvent[] = [];
  customTokens: Map<number, string>;
  transition: any;
  transWP: string;
  lastItemAcquired: any = undefined;
  /** Previous possessor for OnItemAcquired (GetModuleItemAcquiredFrom). */
  lastItemAcquiredFrom: GameObject = undefined;
  /** OnItemLost context (GetModuleItemLost / GetModuleItemLostBy). */
  lastItemLost: Item = undefined;
  lastItemLostBy: GameObject = undefined;
  /** Last item equipped on a creature (GetLastItemEquipped). */
  lastItemEquipped: Item = undefined;
  /** Pass AG — OnItemActivated context for GetItemActivated* */
  itemActivated: Item = undefined;
  itemActivator: Creature = undefined;
  itemActivatedTarget: any = undefined;
  itemActivatedTargetLocation: EngineLocation = undefined;
  /** Pass AL — ModuleAccess last-player slots (0x16c / 0x170 / 0x174) */
  lastPlayerDied: Creature = undefined;
  lastPlayerDying: Creature = undefined;
  lastRespawnButtonPresser: Creature = undefined;
  /** Credit sequence (StartCreditSequence / IsCreditSequenceInProgress). */
  creditSequenceInProgress: boolean = false;
  /** ExportAllCharacters pending flag (SetExportAllCharactersPending). */
  exportAllCharactersPending: boolean = false;

  /**
   * List of Areas in the module
   */
  areaList: IAreaListItem[] = [];

  /**
   * Description of module
   */
  description: CExoLocString;

  /**
   * Game hour at which dawn begins (0-23). Area lighting will begin transitioning from Night to Day colors over the course of 1 game hour.
   */
  dawnHour: number;

  /**
   * Game hour at which dusk begins (0-23). Area lighting will begin transitioning from Day to Night colors over the course of 1 game hour
   */
  duskHour: number;

  /**
   * Bit flags specifying what expansion packs are required to run this module. Once a bit is set, it is never unset. Bit 0 = Expansion 1, Bit 1 = Expansion 2, etc
   */
  expansionPack: number = 0;

  /**
   * Arbitrarily generated 16-byte number sequence assigned when toolset creates a new module. It is never
   * modified afterward by toolset. The game saves out 32 bytes instead of 16. Applications other than the toolset
   * can set this to all null bytes when creating a new IFO file.
   */
  id: Uint8Array = new Uint8Array(16);

  /**
   * Name of module
   */
  name: CExoLocString;

  /**
   * Module's Tag
   */
  tag: string;

  /**
   * Name of the modules Voice Over folder
   */
  voId: string;

  /**
   * Module version. Is always set to 3.
   */
  version: number = 3;

  /**
   * Percentage by which to multiply all XP gained through killing creatures.
   */
  xpScale: number = 10;

  /**
   * ResRef of movie in 'movies' folder to play when starting module
   */
  startMovie: string = '';

  /**
   * Keeps track of which id to give the next character created
   */
  nextCharId0: number;

  /**
   * Keeps track of which id to give the next character created
   */
  nextCharId1: number;

  /**
   * Keeps track of which id to give the next object created
   */
  nextObjId0: number;

  /**
   * Keeps track of which id to give the next object created
   */
  nextObjId1: number;

  /**
   * ID to use for the next Effect
   */
  effectNextId: number;
  
  /**
   * @deprecated Deprecated: since NWN
   */
  expansionList: ModuleExpansionEntry[] = [];

  /**
   * @deprecated Deprecated: since NWN
   */
  globalVariableList: any[] = [];

  /**
   * @deprecated Obsolete: since NWN
   */
  hak: string;

  /**
   * @deprecated Deprecated: since NWN
   */
  cutSceneList: ModuleCutSceneEntry[] = [];

  /**
   * limbo creature list (IFO "Creature List", struct type 4).
   */
  limboCreatures: Creature[] = [];

  /** Module-level SW locals (IFO SWVarTable) */
  _locals: { Booleans: boolean[]; Numbers: Record<number, number> } = { Booleans: [], Numbers: {} };
  scriptVarTable: ScriptVarTable = new ScriptVarTable();

  /**
   * always set to 2
   * @deprecated Deprecated: since NWN
   */
  creatorId: number = 2;

  filename: string;
  readyToProcessEvents: boolean = false;
  isSaveGame: boolean = false;
  /**
   * DoUpdate flip-flop — alternates module vs area AIUpdate each frame.
   * 1 = next doUpdate runs module.aiUpdate; 0 = area.aiUpdate.
   */
  _doUpdateFlip: number = 1;
  /** Elapsed ms since last module heartbeat (5999ms threshold). */
  /** World time of the last heartbeat; unset until the module's first turn. */
  _moduleHeartbeatDay: number = 0;
  _moduleHeartbeatTime: number = 0;
  _moduleHeartbeatInitialized: boolean = false;

  constructor(){
    this.scripts = {} as { [key in ScriptHook]?: NWScriptInstance };
    this.archives = [];
    this.effects = [];
    this.eventQueue = [];
    this.area = new Area();
    this.timeManager = new ModuleTimeManager();
    this.aiScheduler = new AIScheduler();
    this.customTokens = new Map();

    this.initProperties();
  }

  update(delta: number = 0){
    if(this.area){
      this.area.update(delta);
    }
  }

  initProperties(){
    this.expansionPack;
    this.areaList = [];
    this.dawnHour;
    this.description = new CExoLocString();
    this.duskHour;
    this.entryArea;
    this.entryDirectionX;
    this.entryDirectionY;
    this.entryX;
    this.entryY;
    this.entryZ;
    
    this.isSaveGame = false;
    this.name = new CExoLocString();

    this.nextCharId0 = 0; // DWORD Keeps track of which id to give the next character created
    this.nextCharId1 = 0; // DWORD -
    this.nextObjId0  = 0; // DWORD Keeps track of which id to give the next object created
    this.nextObjId1  = 0; // DWORD -
    this.effectNextId = 1;

    this.tag;
    this.voId = '';
    this.version;
    this.xpScale;
  }

  setFromIFO( ifo: GFFObject, isLoadingSave = false ){
    if(!(ifo instanceof GFFObject)){ return; }
    this.ifo = ifo;
    const root = ifo.RootNode;
    // A module the party has been in before comes back from its stored copy.
    this.isSaveGame = isLoadingSave || !!readInt(root, 'Mod_IsSaveGame');

    //Setup Module Calendar
    this.timeManager.setFromIFO(ifo, isLoadingSave);
    
    const areaList = ifo.getFieldByLabel('Mod_Area_list');
    const areaCount = areaList?.getChildStructs().length ?? 0;

    this.areaName = areaCount ? readResRef(areaList.childStructs[0], 'Area_Name') : '';

    this.areaList = [];
    //KOTOR modules should only ever have one area. But just incase lets loop through the list
    for(let i = 0; i < areaCount; i++){
      let Mod_Area = areaList.childStructs[0];
      const area: IAreaListItem = {} as any;

      if(Mod_Area.hasField('Area_Name'))
        area.areaName = Mod_Area.getFieldByLabel('Area_Name').getValue()

      if(Mod_Area.hasField('ObjectId'))
        area.objectId = Mod_Area.getFieldByLabel('ObjectId').getValue()

      this.areaList.push(area);
    }

    //LISTS
    if(ifo.RootNode.hasField('Expansion_Pack')){
      this.expansionPack = ifo.getFieldByLabel('Expansion_Pack').getValue();
    }else{
      this.expansionPack = 0;
    }

    // What a module leaves out has a default.
    this.creatorId = readInt(root, 'Mod_Creator_ID');
    this.description = root.hasField('Mod_Description') ? ifo.getFieldByLabel('Mod_Description').getCExoLocString() : new CExoLocString();

    this.entryArea = readResRef(root, 'Mod_Entry_Area');
    // Without the second half of the direction the party faces east.
    const hasDirection = root.hasField('Mod_Entry_Dir_Y');
    this.entryDirectionX = hasDirection ? readFloat(root, 'Mod_Entry_Dir_X') : 1;
    this.entryDirectionY = readFloat(root, 'Mod_Entry_Dir_Y');
    this.entryX = readFloat(root, 'Mod_Entry_X');
    this.entryY = readFloat(root, 'Mod_Entry_Y');
    this.entryZ = readFloat(root, 'Mod_Entry_Z');

    this.hak = readString(root, 'Mod_Hak');
    this.id = ifo.getFieldByLabel('Mod_ID')?.getVoid(); //Generated by the toolset (Not sure if it is used in game)
    this.name = root.hasField('Mod_Name') ? ifo.getFieldByLabel('Mod_Name').getCExoLocString() : new CExoLocString();

    //Mod_Tokens
    if(this.isSaveGame && root.hasField('Mod_Tokens')){
      const tokenList = ifo.getFieldByLabel('Mod_Tokens').getChildStructs();
      for(let i = 0, len = tokenList.length; i < len; i++){
        this.setCustomToken(
          tokenList[i].getFieldByLabel('Mod_TokensNumber').getValue(),
          tokenList[i].getFieldByLabel('Mod_TokensValue').getValue()
        );
      }
      SaveLoadAudit.logLoadStage('Mod_Tokens', { tokens: this.customTokens.size });
    }

    if(ifo.RootNode.hasField('Mod_PlayerList') && isLoadingSave){
      const playerList = ifo.getFieldByLabel('Mod_PlayerList').getChildStructs();
      if(playerList.length){
        GameState.PartyManager.PlayerTemplate = GFFObject.FromStruct(playerList[0]);
        // pc.utc holds the real player while an NPC leads the party. Saves
        // without one leave an empty template, which would turn the player's
        // name tokens into "undefined".
        const savedPC = GameState.SaveGame.pc;
        const hasSavedPC = !!savedPC?.RootNode?.hasField('FirstName');
        GameState.PartyManager.ActualPlayerTemplate = hasSavedPC
          ? savedPC
          : GameState.PartyManager.PlayerTemplate;
        GameState.PartyManager.ResolveSwitchedPlayerFromSave(hasSavedPC);
        // if(GameState.PartyManager.PlayerTemplate.getFieldByLabel('IsPC').getValue){
        // GameState.PartyManager.ActualPlayerTemplate = GameState.PartyManager.PlayerTemplate;
        // }else{
        // GameState.PartyManager.ActualPlayerTemplate = GameState.SaveGame.pc;
        // }
      }
    }

    //Scripts
    for(const hook of MODULE_SCRIPT_HOOKS){
      this.scriptResRefs.set(hook, readResRef(ifo.RootNode, hook));
    }

    if(ifo.RootNode.hasField('Mod_StartMovie')){
      this.startMovie = ifo.getFieldByLabel('Mod_StartMovie').getValue();
    }else{
      this.startMovie = '';
    }

    // The game lowercases the module tag on load, as it does every object tag.
    this.tag = readTag(root, 'Mod_Tag');

    if(ifo.RootNode.hasField('Mod_VO_ID')){
      this.voId = ifo.getFieldByLabel('Mod_VO_ID').getValue();
    }

    this.version = readInt(root, 'Mod_Version');
    this.xpScale = readInt(root, 'Mod_XPScale', 10);

    if(ifo.RootNode.hasField('Mod_NextCharId0'))
      this.nextCharId0 = ifo.getFieldByLabel('Mod_NextCharId0').getValue();

    if(ifo.RootNode.hasField('Mod_NextCharId1'))
      this.nextCharId1 = ifo.getFieldByLabel('Mod_NextCharId1').getValue();

    if(ifo.RootNode.hasField('Mod_NextObjId0'))
      this.nextObjId0 = ifo.getFieldByLabel('Mod_NextObjId0').getValue();

    if(ifo.RootNode.hasField('Mod_NextObjId1'))
      this.nextObjId1 = ifo.getFieldByLabel('Mod_NextObjId1').getValue();

    // New objects get ids after the last one given out here before, which
    // something no longer around may still be known by.
    if(this.isSaveGame && this.nextObjId0){
      GameState.GameObjectManager.reserveObjectId(this.nextObjId0 - 1);
    }

    if(ifo.RootNode.hasField('Mod_Effect_NxtId')){
      const nxt = ifo.getFieldByLabel('Mod_Effect_NxtId').getValue();
      this.effectNextId = typeof nxt === 'bigint' ? Number(nxt) : (nxt || 1);
    }else{
      this.effectNextId = 1;
    }

    // Limbo creatures (LoadLimboCreatures)
    this.limboCreatures = [];
    if(ifo.RootNode.hasField('Creature List')){
      const limboList = ifo.getFieldByLabel('Creature List').getChildStructs();
      for(let i = 0; i < limboList.length; i++){
        const strt = limboList[i];
        if(strt.type !== 4 && strt.type !== undefined){
          // only loads element type 4; accept missing type from older writers
        }
        try{
          const creature = new Creature(GFFObject.FromStruct(strt));
          creature.load();
          this.limboCreatures.push(creature);
        }catch(e){
          console.warn('Module.setFromIFO limbo creature', e);
        }
      }
      SaveLoadAudit.logLoadStage('limbo', { creatures: this.limboCreatures.length });
    }

    // Mod_CutSceneList / Mod_Expan_List
    this.cutSceneList = [];
    if(ifo.RootNode.hasField('Mod_CutSceneList')){
      const list = ifo.getFieldByLabel('Mod_CutSceneList').getChildStructs();
      for(let i = 0; i < list.length; i++){
        const s = list[i];
        this.cutSceneList.push({
          name: s.hasField('CutScene_Name') ? s.getFieldByLabel('CutScene_Name').getValue() : '',
          id: s.hasField('CutScene_ID') ? (s.getFieldByLabel('CutScene_ID').getValue() | 0) : 0,
        });
      }
    }
    this.expansionList = [];
    if(ifo.RootNode.hasField('Mod_Expan_List')){
      const list = ifo.getFieldByLabel('Mod_Expan_List').getChildStructs();
      for(let i = 0; i < list.length; i++){
        const s = list[i];
        this.expansionList.push({
          name: s.hasField('Expansion_Name') ? s.getFieldByLabel('Expansion_Name').getCExoLocString() : new CExoLocString(),
          id: s.hasField('Expansion_ID') ? (s.getFieldByLabel('Expansion_ID').getValue() | 0) : 0,
        });
      }
    }

    // Module SWVarTable / named VarTable
    this._locals = { Booleans: [], Numbers: {} };
    this.scriptVarTable = new ScriptVarTable();
    SwVarTableSerializer.deserialize(this, ifo.RootNode);
    if(ifo.RootNode.hasField('VarTable')){
      this.scriptVarTable.loadFromListField(ifo.getFieldByLabel('VarTable'));
    }
  }

  addObjectToLimbo(creature: Creature){
    if(!creature) return;
    creature.area?.detachObject(creature);
    if(this.limboCreatures.indexOf(creature) < 0){
      this.limboCreatures.push(creature);
    }
  }

  removeObjectFromLimbo(creature: Creature){
    const idx = this.limboCreatures.indexOf(creature);
    if(idx >= 0) this.limboCreatures.splice(idx, 1);
  }

  isObjectInLimbo(creature: Creature){
    return this.limboCreatures.indexOf(creature) >= 0;
  }

  getModuleSWVarTableSaveStruct(){
    return SwVarTableSerializer.serialize(this);
  }

  /** module SWVarTable — Get/SetLocalBoolean on GetModule */
  getLocalBoolean(index: number){
    if(!isLocalBooleanIndex(index)) return false;
    return !!this._locals.Booleans[index];
  }

  getLocalNumber(index: number){
    return this._locals.Numbers[index] ? this._locals.Numbers[index] as number : 0;
  }

  setLocalBoolean(index: number, bool: boolean){
    if(!isLocalBooleanIndex(index)) return;
    this._locals.Booleans[index] = !!bool;
  }

  setLocalNumber(index: number, value: number){
    this._locals.Numbers[index] = value & 0xFF;
  }

  addEffect(effect?: GameEffect, lLocation?: EngineLocation){
    if(!(effect instanceof GameEffect)){ return; }

    // Linked effects are placed one by one, each lasting as long as the link.
    if(effect.type === GameEffectType.EffectLink && lLocation){
      const linked = effect as EffectLink;
      linked.updateLinked();
      for(const child of [linked.effect1, linked.effect2]){
        if(child) this.addEffect(child, lLocation);
      }
      return;
    }

    // location AOE: spawn AreaEffect at lLocation
    if(effect.type === GameEffectType.EffectAreaOfEffect && lLocation){
      const aoeEffect = effect as EffectAreaOfEffect;
      aoeEffect.applyLocation = lLocation;
      effect.setAttachedObject(this as any);
      effect.loadModel();
      effect.onApply(this as any);
      this.effects.push(effect);
      return;
    }

    // A summon belongs to whoever made it, and arrives at the location.
    if(effect.type === GameEffectType.EffectSummonCreature && lLocation){
      const creator = effect.getCreator();
      if(!isCreature(creator)) return;
      effect.setObject(0, this.area);
      effect.setFloat(0, lLocation.position.x);
      effect.setFloat(1, lLocation.position.y);
      effect.setFloat(2, lLocation.position.z);
      creator.addEffect(effect);
      return;
    }

    // A bare location has nobody to hurt, heal or hinder.
    if(effect.type !== GameEffectType.EffectVisualEffect && effect.type !== GameEffectType.EffectSummonCreature){ return; }

    sharedVisuals()?.atPlace(effect, lLocation.position);
    effect.loadModel();
    const effects = this.effects;
    const object: any = {
      context: GameState,
      model: new Group(),
      position: lLocation.position,
      effects: [effect] as GameEffect[],
      // The placeholder only carries this effect and leaves with it.
      removeEffect: function(effect: GameEffect){
        const own = this.effects.indexOf(effect);
        if(own < 0) return;
        this.effects.splice(own, 1);
        const index = effects.indexOf(effect);
        if(index >= 0) effects.splice(index, 1);
        effect.onRemove();
        this.model.removeFromParent();
      }
    };

    object.audioEmitter = new AudioEmitter(AudioEngine.GetAudioEngine());
    object.audioEmitter.type = AudioEmitterType.POSITIONAL;
    object.audioEmitter.setMaxDistance(50);
    object.audioEmitter.setPriorityGroupId(AudioPriorityGroup.NORMAL_SPELL_EFFECTS);
    object.audioEmitter.load();
    object.audioEmitter.setPosition(lLocation.position.x, lLocation.position.y, lLocation.position.z);

    object.model.position.copy(lLocation.position);

    // Attach to the location node, not the module — impact models hang off
    // object.model so the VFX renders at lLocation.
    effect.setAttachedObject(object);
    GameState.group.effects.add(object.model);
    this.effects.push(effect);
    effect.onApply(object);
  }

  addEvent(event: GameEvent){
    if(this.eventQueue.indexOf(event) >= 0){ return; }
    queueEvent(this.eventQueue, event);
  }

  /** Events to save: those waiting in the queue, and powers still on their way. */
  getEventsToSave(): GameEvent[] {
    const impacts = (this.area?.spellInstances ?? []).map((cast) => cast.createImpactEvent());
    return [...this.eventQueue, ...impacts.filter((event) => event !== undefined)];
  }

  /** On a guest: keeps visuals moving, and leaves every other effect to the host. */
  #updateVisuals(delta: number): void {
    const update = (effects: GameEffect[]) => {
      for(const effect of effects.slice()){
        if(effect.type === GameEffectType.EffectVisualEffect || effect.type === GameEffectType.EffectBeam) effect.update(delta);
      }
    };
    update(this.effects);
    for(const creature of GameState.PartyManager.party) if(creature) update(creature.effects);
    for(const creature of this.area?.creatures ?? []) update(creature.effects);
    for(const placeable of this.area?.placeables ?? []) update(placeable.effects);
    for(const door of this.area?.doors ?? []) update(door.effects);
  }

  tick(delta = 0){

    if(this.readyToProcessEvents){

      // The host's game decides what happens; a guest only shows it.
      if(isMultiplayerGuest()){
        this.area?.update(delta);
        this.timeManager.update(delta);
        this.#updateVisuals(delta);
        return;
      }

      //Process EffectList (module-level VFX / effects still tick every frame)
      let elLen = this.effects.length - 1;
      for(let i = elLen; i >= 0; i--){
        this.effects[i].update(delta);
      }

      GameState.PartyManager.UpdateLeaderSenses();
      GameState.PartyManager.UpdateCompanionDistances(delta);
      GameState.PartyManager.updateFollow(delta);
      GameState.FeedbackMessageManager.updateTargetTexts(delta);

      // Budgeted AI + event drain + creature loco
      this.aiScheduler.update(delta);

      // Alternate module / area heartbeat
      this.doUpdate(delta);

      if(this.area){
        this.area.update(delta);
      }

      this.timeManager.update(delta);

    }

  }

  /**
   * DoUpdate — alternates each frame between
   * module AIUpdate and area AIUpdate.
   */
  doUpdate(delta: number = 0){
    if(this._doUpdateFlip){
      this._doUpdateFlip = 0;
      this.aiUpdate();
    }else{
      this._doUpdateFlip = 1;
      if(this.area){
        this.area.aiUpdate();
      }
    }
  }

  /**
   * AIUpdate — Mod_OnHeartbeat every 5999ms of world time. The module only
   * gets every other frame, so its own frames' lengths would run at half speed.
   */
  aiUpdate(){
    const clock = this.timeManager;
    if(!this._moduleHeartbeatInitialized){
      this._moduleHeartbeatInitialized = true;
      this._moduleHeartbeatDay = clock.pauseDay;
      this._moduleHeartbeatTime = clock.pauseTime;
      return;
    }
    if(clock.getMilisecondsElapsed(this._moduleHeartbeatDay, this._moduleHeartbeatTime) > 5999){
      this._moduleHeartbeatDay = clock.pauseDay;
      this._moduleHeartbeatTime = clock.pauseTime;
      const onHeartbeat = this.scripts[ScriptHook.ModuleOnHeartbeat];
      if(onHeartbeat){
        try{
          // Module scripts run against the area object (see initScripts)
          onHeartbeat.run(this.area ?? this, 0);
        }catch(e){
          console.error('Module.aiUpdate Mod_OnHeartbeat', e);
        }
      }
    }
  }

  tickPaused(delta = 0){
    if(this.readyToProcessEvents){
      // TimeStop exclusions still receive aiUpdate while paused
      this.aiScheduler.updatePaused(delta);
      if(this.area){
        this.area.updatePaused(delta);
      }
    }
  }

  /** Turn the map's return-to-Ebon-Hawk button on or off and set its text and question. */
  setReturnStrRef(enabled = false, str1 = -1, str2 = -1){
    GameState.PartyManager.ShowReturnToEbonHawk = !!enabled;
    GameState.PartyManager.ReturnStrRef = str1;
    GameState.PartyManager.ReturnQueryStrRef = str2;
  }

  async loadScene(){
    try{
      GameState.PartyManager.party = [];
      
      GameState.GameObjectManager.ResetPlayerId();

      // Scene ambient = ARE DynAmbientColor (SetAmbient). Sun/moon ambient
      // is the directional light ambient channel via applyLightingColors.

      GameState.camera.position.setX(this.entryX);
      GameState.camera.position.setY(this.entryY);
      GameState.camera.position.setZ(this.entryZ + 2);
      GameState.camera.rotation.set(Math.PI / 2, -Math.atan2(this.entryDirectionX, this.entryDirectionY), 0);

      //this.camera.pitch = MathUtils.radToDeg(this.camera.rotation.y) * -1;
      //this.camera.yaw = MathUtils.radToDeg(this.camera.rotation.x);

      const ypr = this.toEulerianAngle(GameState.camera.quaternion);

      GameState.camera.userData.pitch = MathUtils.radToDeg(ypr.pitch);
      GameState.camera.userData.yaw = MathUtils.radToDeg(ypr.yaw) * -1;

      if (GameState.camera.userData.pitch > 89.0)
        GameState.camera.userData.pitch = 89.0;
      if (GameState.camera.userData.pitch < -89.0)
        GameState.camera.userData.pitch = -89.0;

      GameState.MenuManager.LoadScreen.setProgress(0);

      await this.area.loadScene();
      this.transWP = null;
    }catch(e){
      console.error(e);
    }finally{
      // What comes into the area from here on may come from the .hak.
      ResourceLoader.releaseHeldFiles();
    }
  }

  async initScripts(){
    for(let [key, resRef] of this.scriptResRefs){
      const script = GameState.NWScript.Load(resRef);
      if(!script){ continue; }
      script.moduleSelf = true;
      this.scripts[key] = script;
      if(this.area){
        script.bindOwner(this.area, key);
      }else{
        script.scriptKey = key;
        script.ownerObjectId = -1;
        script.ownerTag = this.tag || '';
        script.ownerLabel = this.tag || 'Module';
        script.ownerKind = 'module';
        script.sendToDebugger(IPCMessageType.UpdateScriptOwner);
      }
    }

    // Module scripts run on the area, so it is asked who entered.
    if(this.area){ this.area.lastEnteringObject = GameState.PartyManager.party[0]; }

    const onLoad = this.scripts[ScriptHook.ModuleOnLoad];
    if(onLoad){
      onLoad.enteringObject = GameState.PartyManager.party[0];
      onLoad.run(this.area, 0);
    }

    const onPlayerClientEnter = this.scripts[ScriptHook.ModuleOnPlayerClientEnter];
    if(onPlayerClientEnter){
      onPlayerClientEnter.enteringObject = GameState.PartyManager.party[0];
      onPlayerClientEnter.run(this.area, 0);
    }
  }

  /** Pass AL — set lastPlayerDied + Mod_OnPlrDeath (ModuleAccess 0x16c). */
  notifyPlayerDied(creature: Creature){
    if(!creature) return;
    this.lastPlayerDied = creature;
    const script = this.scripts[ScriptHook.ModuleOnPlayerDeath];
    if(script){
      script.run(this.area ?? this, 0);
    }
  }

  /** Pass AL — set lastPlayerDying + Mod_OnPlrDying (ModuleAccess 0x170). */
  notifyPlayerDying(creature: Creature){
    if(!creature) return;
    this.lastPlayerDying = creature;
    const script = this.scripts[ScriptHook.ModuleOnPlayerDying];
    if(script){
      script.run(this.area ?? this, 0);
    }
  }

  /** The respawn button's script. Neither game has such a button, so nothing calls this. */
  notifyRespawnButtonPresser(creature: Creature){
    if(!creature) return;
    this.lastRespawnButtonPresser = creature;
    const script = this.scripts[ScriptHook.ModuleOnSpawnButtonDown];
    if(script){
      script.run(this.area ?? this, 0);
    }
  }

  /** An item was put on: its script runs once the item is in place. */
  notifyItemEquipped(item: Item){
    this.lastItemEquipped = item;
    this.scripts[ScriptHook.ModuleOnEquipItem]?.run(this.area ?? this, 0);
  }

  /** The player's character went up a level. */
  notifyPlayerLevelUp(){
    this.scripts[ScriptHook.ModuleOnPlayerLevelUp]?.run(this.area ?? this, 0);
  }

  /**
   * Remember how far the object ids have got. They start over when the module
   * is unloaded, which on a transition is before it is stored.
   */
  noteIdCounters(){
    const { COUNT, PLAYER_ID } = GameState.GameObjectManager;
    this.nextObjId0 = Math.max(this.nextObjId0, COUNT);
    this.nextCharId0 = this.nextCharId0 ? Math.min(this.nextCharId0, PLAYER_ID) : PLAYER_ID;
    this.nextCharId1 ||= GameObjectConstant.PLAYER_ID;
  }

  setCustomToken(tokenNumber = 0, tokenValue = ''){
    this.customTokens.set(tokenNumber, tokenValue);
  }

  /** The token's text, which can be blank; undefined when it was never set. */
  getCustomToken(tokenNumber: any): string | undefined {
    return this.customTokens.get(tokenNumber);
  }

  initEventQueue(){
    //Load module EventQueue after the area is intialized so that GameObject ID's are set
    EventQueueSerializer.deserialize(
      this,
      this.ifo.RootNode,
      (struct) => GameEventFactory.EventFromStruct(struct),
    );
  }

  dispose(){
    GameState.collisionList = [];
    
    //Remove all effects
    if(this){
      while(this.effects.length){
        const effect = this.effects.shift();
        // One at a spot has a placeholder in the scene, which would stay there.
        if(effect.object !== (this as any)) effect.object?.removeEffect(effect);
        effect.dispose();
      }
    }

    //Cleanup texture cache
    Array.from(TextureLoader.textures.keys()).forEach( (key) => {
      TextureLoader.textures.get(key).dispose();
      TextureLoader.textures.delete(key); 
    });

    if(GameState.PartyManager.Player){
      GameState.PartyManager.Player.destroy();
      GameState.PartyManager.Player = undefined;
    }

    //Clear emitters
    while (GameState.group.emitters.children.length){
      GameState.group.emitters.remove(GameState.group.emitters.children[0]);
    }

    // Each waypoint marker points at its room, and through it at the whole area.
    while (GameState.group.waypoints.children.length){
      GameState.group.waypoints.remove(GameState.group.waypoints.children[0]);
    }
    
    if(this.area){
      this.area.dispose();
    }
  }

  /** `always` writes the module even where the game keeps no state for it. */
  async save( isSaveGame = false, always = false ){
    GameState.PartyManager.Save();
    this.noteIdCounters();

    const runtime = getDefaultRuntimeContext();
    const ifo = ModuleIFOSerializer.serialize(this, {
      isSaveGame,
      gameKey: runtime.getGameKey(),
      controlledNpcIndex: runtime.getControlledNpcIndex?.() ?? -1,
      playerUtc: GameState.PartyManager.Player,
    });
    this.ifo = ifo;

    const sav = new ERFObject();
    // module saves are MOD V1.0 ERFs
    sav.header.fileType = 'MOD ';
    sav.header.fileVersion = 'V1.0';
    sav.addResource('module', ResourceTypes['ifo'], this.ifo.getExportBuffer());
    for(let i = 0; i < this.areas.length; i++){
      const area = this.areas[i];
      sav.addResource(area.name, ResourceTypes['are'], area.are.getExportBuffer());
      sav.addResource(area.name, ResourceTypes['git'], area.git.getExportBuffer());
    }

    if(always || this.includeInSave()){
      await sav.export( path.join(CurrentGame.gameinprogress_dir, this.filename+'.sav') );
    }
    
    console.log('Current Module Exported', this.filename);

    await GameState.InventoryManager.Save();
    await GameState.PartyManager.ExportPartyMemberTemplates();
    await GameState.FactionManager.Export( path.join(CurrentGame.gameinprogress_dir, 'repute.fac') );
  }

  /**
   * IncludeModuleInSave (modulesave.2da IncludeInSave).
   * Default true when the table/row is missing.
   */
  includeInSave(){
    return ModuleSaveTable.includeInSave(this.filename);
  }

  static async GetModuleMod(resRef = ''){
    const resource_path = path.join('modules', `${resRef}.mod`);
    try{
      const mod = new ERFObject(resource_path);
      await mod.load();
      // Most modules have no .mod; reading one that isn't there gives an empty archive.
      if(!mod.resources.length){ return undefined; }
      console.log('Module.GetModuleMod success', resource_path);
      return mod;
    }catch(e){
      console.error('Module.GetModuleMod failed', resource_path);
      console.error(e);
      return undefined;
    }
  }

  static async GetModuleHak(resRef: string): Promise<ERFObject> {
    const hak = new ERFObject(path.join('hak', `${resRef}.hak`));
    await hak.load();
    if(!hak.resources.length) throw new Error(`The module needs ${resRef}.hak, which could not be read.`);
    return hak;
  }

  static async GetModuleRimA(resRef = ''): Promise<RIMObject> {
    const resourcePath = path.join('modules', `${resRef}.rim`);
    try{
      const rim = new RIMObject(resourcePath);
      await rim.load();
      return rim;
    }catch(e){
      if(!isMissingPathError(e)){
        console.error('Module.GetModuleRimA failed', resourcePath);
        console.error(e);
      }
      return undefined;
    }
  }

  static async GetModuleRimB(resRef = ''): Promise<RIMObject> {
    const resourcePath = path.join('modules', `${resRef}_s.rim`);
    try{
      const rim = new RIMObject(resourcePath);
      await rim.load();
      return rim;
    }catch(e){
      // Not every module has a _s.rim.
      if(!isMissingPathError(e)){
        console.log('Module.GetModuleRimB failed', resourcePath);
        console.error(e);
      }
      return undefined;
    }
  }

  static async GetModuleLipsLoc(): Promise<ERFObject> {
    const resourcePath = path.join('lips', 'localization.mod');
    try{
      const mod = new ERFObject(resourcePath);
      await mod.load();
      console.log('Module.GetModuleLipsLoc success', resourcePath);
      return mod;
    }catch(e){
      console.log('Module.GetModuleLipsLoc failed', resourcePath);
      console.error(e);
      return undefined;
    }
  }

  static async GetModuleLips(resRef = ''): Promise<ERFObject> {
    const resource_path = path.join('lips', `${resRef}_loc.mod`);
    try{
      const mod = new ERFObject(resource_path);
      await mod.load();
      return mod;
    }catch(e){
      console.log('Module.GetModuleLips failed', resource_path);
      console.error(e);
      return undefined;
    }
  }

  static async GetModuleDLG(resRef = ''): Promise<ERFObject> {
    let resourcePath = path.join('modules', `${resRef}_dlg.erf`);
    try{
      const erf = new ERFObject(resourcePath);
      await erf.load();
      return erf;
    }catch(e){
      console.log('Module.GetModuleDLG failed', resourcePath);
      console.error(e);
      return undefined;
    }
  }

  /**
   * The archives a module loads from, the one that wins first. Multiplayer mods
   * come before all of the module's own. Of those its .rim files come first, then
   * its saved state, then its .mod if there is one, or else TSL's _dlg.erf. The
   * lips come last, the shared ones first. A .mod stands on its own, so nothing
   * from the .rim files (or _dlg.erf) mixes with it.
   */
  static async GetModuleArchives(modName = ''): Promise<(RIMObject|ERFObject)[]> {
    const archives: (RIMObject|ERFObject)[] = [];
    const add = (archive: unknown): boolean => {
      if(!(archive instanceof ERFObject || archive instanceof RIMObject)) return false;
      archives.push(archive);
      return true;
    };

    const isModuleSaved = await CurrentGame.IsModuleSaved(modName);

    try{
      archives.push(...await multiplayerArchives(modName));

      const mod = await Module.GetModuleMod(modName);

      if(!mod){
        // A saved module's state stands in for its first .rim file.
        if(!isModuleSaved) add(await Module.GetModuleRimA(modName));
        add(await Module.GetModuleRimB(modName));
      }

      if(isModuleSaved) add(await CurrentGame.GetModuleRim(modName));

      if(mod){
        add(mod);
      }else if(GameState.GameKey == GameEngineType.TSL){
        add(await Module.GetModuleDLG(modName));
      }

      add(await Module.GetModuleLipsLoc());
      add(await Module.GetModuleLips(modName));
    }catch(e){
      console.error(e);
    }

    return archives;
  }

  /**
   * The .hak files opened so far, the newest first. They stay open until the
   * game is closed, behind the files of every module loaded after them.
   */
  static openHaks: ERFObject[] = [];

  /** What an area is built from. It is read before the module's .hak is opened. */
  static readonly AreaDataTypes: ReadonlySet<number> = new Set([
    'ifo', 'are', 'git', 'pth', 'lyt', 'wok', 'dwk', 'pwk',
    'utc', 'utd', 'ute', 'uti', 'utm', 'utp', 'uts', 'utt', 'utw',
  ].map((ext) => ResourceTypes[ext]));

  /**
   * Open the .hak a module names. It comes behind the .rim files and before the
   * rest, but an area's own data still comes from the module while it loads. One
   * that was open already is read again and keeps its place.
   */
  static async openHak(resRef: string, archives: (RIMObject|ERFObject)[]): Promise<void> {
    const hak = await Module.GetModuleHak(resRef);
    const open = Module.openHaks.findIndex((other) => other.resource_path.toLowerCase() === hak.resource_path.toLowerCase());
    if(open >= 0){
      Module.openHaks[open] = hak;
      await ResourceLoader.InitModuleCache([...archives, ...Module.openHaks]);
      return;
    }
    const mods = archives.filter(isModArchive);
    const own = archives.filter((archive) => !isModArchive(archive));
    const isRim = (archive: RIMObject|ERFObject) => archive instanceof RIMObject;
    await ResourceLoader.InitModuleCache([
      ...mods, ...own.filter(isRim), hak, ...own.filter((archive) => !isRim(archive)), ...Module.openHaks,
    ], { archive: hak, types: Module.AreaDataTypes });
    Module.openHaks.unshift(hak);
  }

  static async GetModuleProjectArchives(modName = ''): Promise<(RIMObject|ERFObject)[]> {
    return new Promise<(RIMObject|ERFObject)[]> ( async (resolve, reject) => {
      let archives: any[] = [];
      let archive = undefined;

      try{
        //Locate the module's RIM file
        archive = await Module.GetModuleRimA(modName);
        if(archive instanceof RIMObject){
          archives.push(archive);
        }

        //Locate the module's RIM_S file
        archive = await Module.GetModuleRimB(modName);
        if(archive instanceof RIMObject){
          archives.push(archive);
        }

        //Locate the module's dialog MOD file (TSL)
        archive = await Module.GetModuleDLG(modName);
        if(archive instanceof ERFObject){
          archives.push(archive);
        }
      }catch(e){
        console.error(e);
      }
      
      //Return the archive array
      resolve(archives);
    });
  }

  //ex: end_m01aa end_m01aa_s
  static async Load(modName: string, waypoint?: string){
    console.log('Load', modName);
    if(!modName){ return new Module(); }
    try{
      const archives = await Module.GetModuleArchives(modName);
      return await Module.LoadFromArchives(archives, waypoint, modName);
    }catch(e){
      console.log(`Module.Load: failed to load module.`);
      console.error(e);
    }
  }

  /**
   * Load a module from already-opened archives (in-memory ERF/RIM).
   * Used by Forge playable preview so disk `modules/*.mod` is not required.
   */
  /**
   * Game time a PC autosave carries into the module it enters; the next load
   * starts from it as a transition would from the module being left.
   */
  static pendingTransitionTime?: { pauseDay: number; pauseTime: number };

  /**
   * Ids the party brings into the next module: the player and its equipped
   * items, each companion's saved template (its own id and its items) and the
   * party inventory. The party list itself is already empty by then.
   */
  static collectCarriedObjectIds(): number[] {
    const ids: number[] = [];
    const PM = GameState.PartyManager;
    const player = PM.Player;
    if(player){
      ids.push(player.id);
      for(const item of Object.values(player.equipment || {})){
        if(item) ids.push((item as any).id);
      }
    }
    const templates = [
      PM.PlayerTemplate?.RootNode,
      ...(PM.CurrentMembers || []).map((member: any) => PM.NPCS[member.memberID]?.template?.RootNode),
    ];
    for(const root of templates){
      if(!root) continue;
      if(root.hasField('ObjectId')) ids.push(root.getFieldByLabel('ObjectId').getValue());
      for(const list of ['Equip_ItemList', 'ItemList']){
        if(!root.hasField(list)) continue;
        for(const struct of root.getFieldByLabel(list).getChildStructs()){
          if(struct.hasField('ObjectId')) ids.push(struct.getFieldByLabel('ObjectId').getValue());
        }
      }
    }
    for(const item of GameState.InventoryManager.everythingCarried()){
      if(item) ids.push(item.id);
    }
    return ids;
  }

  static async LoadFromArchives(archives: (RIMObject|ERFObject)[], waypoint?: string, modName = 'preview'){
    const carried = Module.pendingTransitionTime;
    Module.pendingTransitionTime = undefined;
    const transitionCalendar = carried ?? (!GameState.isLoadingSave && GameState.module?.filename
      ? GameState.module.timeManager.calendar.clone()
      : undefined);
    const module = new Module();
    module.filename = modName;
    module.transWP = waypoint;
    if(!archives?.length){
      return module;
    }
    try{
      // The party and everything it carries come back with the ids they had,
      // so the new module must not hand those ids out first. Effects that an
      // equipped item created (a disguise) find that item by its id.
      const carriedIds = GameState.isLoadingSave ? [] : Module.collectCarriedObjectIds();
      GameState.GameObjectManager.Reset();
      for(const id of carriedIds){
        GameState.GameObjectManager.reserveObjectId(id);
      }
      // A save restores its own inventory below; a transition keeps the
      // carried items, which must be findable by id again.
      if(!GameState.isLoadingSave){
        GameState.InventoryManager.registerCarriedItems();
      }
      await ResourceLoader.InitModuleCache([...archives, ...Module.openHaks]);
      const ifo_data = await ResourceLoader.loadResource(ResourceTypes['ifo'], 'module');
      const ifo = new GFFObject(ifo_data);
      module.setFromIFO(ifo, GameState.isLoadingSave);
      if(module.hak){
        // Without it the module can't load.
        await Module.openHak(module.hak, archives);
      }
      if(transitionCalendar){
        module.timeManager.pauseDay = transitionCalendar.pauseDay;
        module.timeManager.pauseTime = transitionCalendar.pauseTime;
        module.timeManager.calendar.advanceDayAndTime();
        module.timeManager.dayPhase = module.timeManager.computeDayPhase(module.timeManager.hour);
      }

      const areaName = module.areaName || module.entryArea;
      const gitBuffer = await ResourceLoader.loadResource(ResourceTypes['git'], areaName);
      const git = new GFFObject(gitBuffer);

      const areBuffer = await ResourceLoader.loadResource(ResourceTypes['are'], areaName);
      const are = new GFFObject(areBuffer)
      module.area = new Area(areaName, are, git);
      module.areas = [module.area];
      module.area.module = module;
      module.area.setTransitionWaypoint(module.transWP);
      await module.area.load();

      // area game ObjectId comes from Mod_Area_list (not ARE ID header).
      // Apply before AddObjectById so IFO/save ObjectId is preserved.
      if(module.areaList[0]?.objectId){
        module.area.id = module.areaList[0].objectId >>> 0;
      }
      GameState.GameObjectManager.RegisterObject(module.area);

      GameState.GameObjectManager.module = module;

      if(GameState.isLoadingSave){
        console.log('Module', 'SaveGame.loadInventory');
        await GameState.SaveGame.loadInventory();
      }

      return module;
    }catch(e){
      console.log(`Module.LoadFromArchives: failed to load module.`);
      console.error(e);
      throw e;
    }
  }

  toEulerianAngle(q: any){
  	let ysqr = q.y * q.y;

  	// roll (x-axis rotation)
  	let t0 = +2.0 * (q.w * q.x + q.y * q.z);
  	let t1 = +1.0 - 2.0 * (q.x * q.x + ysqr);
  	let roll = Math.atan2(t0, t1);

  	// pitch (y-axis rotation)
  	let t2 = +2.0 * (q.w * q.y - q.z * q.x);
  	t2 = t2 > 1.0 ? 1.0 : t2;
  	t2 = t2 < -1.0 ? -1.0 : t2;
  	let pitch = Math.asin(t2);

  	// yaw (z-axis rotation)
  	let t3 = +2.0 * (q.w * q.z + q.x *q.y);
  	let t4 = +1.0 - 2.0 * (ysqr + q.z * q.z);
  	let yaw = Math.atan2(t3, t4);

    return {yaw: yaw, pitch: pitch, roll: roll};
  }

  Save(){

    //Export.ifo

    //Export.are

    //Export.git

    return {
      are: null,
      git: null,
      ifo: null
    } as any;

  }

}
