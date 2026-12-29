import { isMultiplayerGuest, isMultiplayerHost, isRemotelyPlayed, openRemoteContainer } from "@engine/multiplayer/multiplayerRole";
import { matchNextHeardString } from "@engine/combat/speakStringBroadcast";
import type { AreaRoom } from "@engine/module/area/AreaRoom";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { AudioEmitter } from "@engine/audio/AudioEmitter";
import { BinaryReader } from "@core/binary/BinaryReader";
import { ModulePlaceableAnimState } from "@core/enums/module/ModulePlaceableAnimState";
import { ModulePlaceableState } from "@core/enums/module/ModulePlaceableState";
import { placeableLeadInRow, resolvePlaceableAnimation } from "@engine/module/animation/resolvePlaceableAnimation";
import { resolveCreatureAnimation } from "@engine/module/animation/resolveCreatureAnimation";
import type { CreatureAnimationContext } from "@engine/module/animation/CreatureAnimationContext";
import { updatePlaceableDialogAnimation } from "@engine/module/animation/placeableDialogAnimation";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GameState } from "@engine/runtime/GameState";
import { FEEDBACK_KEY_USED, findKeyForLock, removeUsedKey } from "@engine/module/lockKey";
import { rememberPlayerLevel, reportLocked } from "@engine/actions/lockPicking";
import { getDefaultRuntimeContext } from "@engine/runtime/context";
import type { SWAnimation } from "@engine/rules/SWAnimation";
import { NWScript } from "@engine/nwscript/NWScript";
import { NWScriptInstance } from "@engine/nwscript/NWScriptInstance";
import { NWScriptEvent } from "@engine/nwscript/events";
import { ExcitedDurationRow } from "@engine/combat/combatEngagement";
import { OdysseyModel, OdysseyWalkMesh } from "@engine/odyssey";
import { CExoLocString } from "@core/resource/CExoLocString";
import { DLGObject } from "@engine/dialog/DLGObject";
import { GFFField } from "@core/resource/GFFField";
import { GFFObject } from "@core/resource/GFFObject";
import { GFFStruct } from "@core/resource/GFFStruct";
import { MDLLoader, ResourceLoader } from "@engine/loaders";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { getModelTint } from "@engine/module/modelTint";
import { GameModels } from "@engine/render/gpu/GameModels";
import { freezeWorldContainer } from "@engine/render/worldMatrix";
import { SWPlaceableAppearance } from "@engine/rules/SWPlaceableAppearance";
import { composeObjectWalkmeshLocalToWorld } from "@engine/pathfinding/doorWalkmeshMatrix";
// import { TwoDAManager, InventoryManager, AppearanceManager, MenuManager, GameObjectManager, FactionManager } from "@engine/managers";
import { AudioEngine } from "@engine/audio/AudioEngine";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { BitWise } from "@core/utility/BitWise";
import { GameEffectFactory } from "@engine/effects/GameEffectFactory";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { GameObject } from "@engine/module/game-object/GameObject";
import { GameObjectLoadPipeline } from "@engine/module/serialization/GameObjectLoadPipeline";
import { placeableSerializer } from "@engine/module/serialization/PlaceableSerializer";
import type { NestedItemEntry } from "@engine/module/serialization/NestedItemListSerializer";
import { Item } from "@engine/module/Item";
import type { Area } from "@engine/module/area/Area";
import type { Creature } from "@engine/module/creature/Creature";
import { DLGConversationType } from "@core/enums/dialog/DLGConversationType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { ModulePlaceableObjectSound } from "@core/enums/module/ModulePlaceableObjectSound";
import { AudioPriorityGroup } from "@core/enums/audio/AudioPriorityGroup";
import { AudioEmitterType } from "@core/enums/audio/AudioEmitterType";
import { SWBodyBag } from "@engine/rules/SWBodyBag";
import { ScriptHook } from "@core/enums/module/ScriptHook";
import { applyTrapTableScript } from "@engine/module/trapTableScript";
import { applyPlaceableDeath } from "@engine/module/placeableDeath";
import { InventoryDisturbType } from "@core/enums/nwscript/InventoryDisturbType";
import { GameObjectConstant } from "@core/enums/module/GameObjectConstant";
import { CombatActionType } from "@core/enums/combat/CombatActionType";
import { setOffMineByAttack } from "@engine/actions/minedObject";
import { Vector3 } from "@math";

import { isCreature } from "@engine/module/guards/isCreature";
import { getSavingThrowEffectBonus } from "@engine/effects/effectBonuses";
import { Dice } from "@core/utility/Dice";
import { DiceType } from "@core/enums/combat/DiceType";
import {
  combineSavingThrow,
  rollSavingThrow,
} from "@engine/module/saving-throw/savingThrowMath";
import { sendFeedbackTo } from "@engine/combat/combatLog";

/** "Empty" and "Nothing", after the name of a container with nothing in it. */
const STRREF_EMPTY = 125550;
const STRREF_NOTHING = 125551;

/** TSL shows a broken container's contents only to a leader this close (m). */
const TSL_BREAK_OPEN_RANGE = 3;
/** placeableobjsnds.2da row of a corpse. */
const CORPSE_SOUND_ROW = 53;

interface AnimStateInfo {
  lastAnimState: ModulePlaceableAnimState;
  currentAnimState: ModulePlaceableAnimState;
  loop: boolean;
  started: boolean;
  /** How fast a script asked for the clip. */
  speed?: number;
  /** Clip that leads from the last pose into this one, until it has played. */
  leadIn?: string;
  leadInStarted?: boolean;
};

enum ModulePlaceableEvent {
  OPEN_START,
  OPEN_END,
  CLOSE_START,
  CLOSE_END,
}

/**
* Placeable class.
*
* Class representing placeable objects found in modules areas.
*
* KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
*
* @file Placeable.ts
* @author KobaltBlu <https://github.com/KobaltBlu>
* @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
* @memberof KotOR
*/
export class Placeable extends GameObject {
  openState: boolean;
  _state: ModulePlaceableState;
  lastUsedBy: any;
  state: ModulePlaceableState;
  bodyBag: number;
  closeLockDC: number;
  disarmDC: number;
  fort: number;
  genericType: number;
  hasInventory: boolean;
  hardness: number;
  interruptable: boolean;
  keyRequired: boolean;
  lockable: boolean;
  locked: boolean;
  openLockDC: number;
  /** TSL lock preset; {@link openLockDC} applies only to the custom one. */
  openLockDiff: number | undefined;
  openLockDiffMod: number | undefined;
  /** TSL: the player's level when this lock was first active, 0 before that. */
  pcLevelAtSpawn: number = 0;
  paletteID: number;
  partyInteract: boolean;
  ref: number;
  static: boolean;
  will: number;
  x: number;
  y: number;
  z: number;
  defaultAnimPlayed: boolean;
  useable: any;
  isBodyBag: boolean = false;
  dieWhenEmpty: boolean = false;
  isCorpse: boolean = false;
  /**
   * IsBodyBagVisible — ordinary bags start hidden under a KeepCorpse shell.
   * Persisted as 1 on save (shells are never serialized); runtime may hide.
   */
  isBodyBagVisible: boolean = true;
  /** Creature/object id that spawned this body bag. */
  sourceCreatureId: number = 0;
  groundPile: boolean = false;
  lightState: any;
  props: any;

  lastObjectOpened: GameObject;
  lastObjectClosed: GameObject;

  animStateInfo: AnimStateInfo = {
    lastAnimState: ModulePlaceableAnimState.DEFAULT,
    currentAnimState: ModulePlaceableAnimState.DEFAULT,
    loop: false,
    started: false
  };
  placeableAppearance: SWPlaceableAppearance;

  constructor ( gff = new GFFObject()) {
    super(gff);
    this.objectType |= GameObjectType.Placeable;
    this.template = gff;

    this.openState = false;
    this._state = ModulePlaceableState.NONE;
    this.lastUsedBy = undefined;

    this.state = ModulePlaceableState.DEFAULT;
    this.appearance = 0;
    this.autoRemoveKey = false;
    this.bodyBag = 0;
    this.closeLockDC = 0;
    // LoadObjectState Commandable default = 1
    this.commandable = true;
    this.currentHP = 0;
    this.description = new CExoLocString();
    this.disarmDC = 0;
    this.fort = 0;
    this.genericType = 0;
    this.hp = 0;
    this.hasInventory = false;
    this.hardness = 0;
    this.interruptable = false;
    this.keyName = '';
    this.keyRequired = false;
    this.loadScreenID = 0;
    this.locName = new CExoLocString();
    this.lockable = false;
    this.locked = false;
    this.min1HP = false;
    this.name = '';
    this.openLockDC = 100;
    this.paletteID = 0;
    this.partyInteract = false;
    this.plot = false;
    // ctor portrait_id = 0xFFFF (save writes empty Portrait when unset)
    this.portraitId = 0xFFFF;
    this.ref = 0;
    this.static = false;
    this.tag = '';
    this.templateResRef = '';
    this.trapDetectDC = 0;
    this.trapDetectable = false;
    this.trapDisarmable = false;
    this.trapFlag = false;
    this.trapOneShot = false;
    this.trapType = 0;
    this.will = 0;

    this.x = 0;
    this.y = 0;
    this.z = 0;
    this.bearing = 0;

    this.defaultAnimPlayed = false;

    this.inventory = [];

    try{
      this.audioEmitter = new AudioEmitter(AudioEngine.GetAudioEngine());
      this.audioEmitter.type = AudioEmitterType.POSITIONAL;
      // this.audioEmitter.setMaxDistance(50);
      this.audioEmitter.setPriorityGroupId(AudioPriorityGroup.ROOM_SOUNDS);
      this.audioEmitter.load();
    }catch(e){
      console.error('AudioEmitter failed to create on object', e);
    }

  }

  onClick(callee: GameObject){
    // A script can keep the player from using things for a moment.
    if(GameState.noClickTimer > 0) return;
    GameState.PartyManager.getCurrentPlayer().actionUseObject( this );
  }

  //---------------//
  // SCRIPT EVENTS
  //---------------//

  /**
   * EventHandler script case 7 (OnDialog).
   * Empty or "default" OnDialog → k_hen_dialogue01.
   */
  override onDialog(oSpeaker: GameObject, listenPatternNumber = -1, conversation: DLGObject = undefined, matchedSubstrings: string[] = []): boolean {
    this.setMatchedSubstrings(matchedSubstrings || []);
    this.lastSpeaker = oSpeaker;
    this.lastListenPatternNumber = listenPatternNumber;

    let nwscript = this.scripts[ScriptHook.PlaceableOnDialog];
    const resRef = nwscript?.name || '';
    if(!nwscript || !resRef || resRef.toLowerCase() === 'default'){
      const fallback = GameState.NWScript.Load('k_hen_dialogue01');
      if(fallback){
        this.scripts[ScriptHook.PlaceableOnDialog] = fallback;
        fallback.bindOwner(this, ScriptHook.PlaceableOnDialog);
        nwscript = fallback;
      }
    }
    if(!nwscript){ return false; }
    nwscript.listenPatternNumber = listenPatternNumber;
    nwscript.listenPatternSpeaker = oSpeaker;
    nwscript.conversation = conversation;
    nwscript.run(this, 0);
    return true;
  }

  /**
   * OnEndDialogue — runs when a conversation in this placeable's area ends.
   */
  override onEndDialog(){
    const nwscript = this.scripts[ScriptHook.PlaceableOnEndDialogue];
    if(!nwscript){ return; }
    nwscript.run(this, 0);
  }

  /**
   * On damaged — effect apply door/placeable BroadcastCombatStateToParty(attacker, INVALID).
   */
  override onDamaged(){
    const damager = this.combatData.lastDamager;
    if(isCreature(damager)){
      damager.broadcastCombatStateToParty();
    }

    const onDamaged = this.scripts[ScriptHook.PlaceableOnDamaged];
    if(onDamaged){
      onDamaged.run(this);
    }

    if(!this.isDead() || this.plot || this.deathApplied) return;
    if(this.hasInventory){
      this.breakOpen();
    }else{
      const death = new GameState.GameEffectFactory.EffectDeath();
      death.setCreator(damager);
      this.addEffect(death, GameEffectDurationType.INSTANT);
    }
    if(isCreature(damager) && !damager.destroyed) damager.clearAllActions();
  }

  /**
   * A container at 0 vitality stays, unlocked and safe from more damage, and
   * opens for the player. TSL only opens it for a leader within three meters.
   */
  private breakOpen(){
    this.plot = true;
    this.locked = false;
    const leader = GameState.PartyManager.party[0];
    if(GameState.GameKey === GameEngineType.TSL && !(leader?.position.distanceTo(this.position) < TSL_BREAK_OPEN_RANGE)) return;
    this.swingOpen();
  }

  /** True once the death sequence has run for this placeable. */
  deathApplied: boolean = false;

  /** Death from a death effect (see applyPlaceableDeath). */
  applyDeath(){
    applyPlaceableDeath(this);
  }

  /**
   * On attacked — EventHandler 0xf attacker broadcast.
   */
  override onAttacked(attackType: CombatActionType){
    const attacker = this.combatData.lastAttacker;
    if(isCreature(attacker)){
      attacker.broadcastCombatStateToParty();
      attacker.removeCombatInvisibilityEffects();
    }
    // Powers have their own event, see triggerSpellCastAtEvent.
    this.scripts[ScriptHook.PlaceableOnMeleeAttacked]?.run(this);
    setOffMineByAttack(this, attackType);
  }

  override triggerHeartbeat(){
    if(!this.canProcessHeartbeat() || this.isDead()){ return; }
    rememberPlayerLevel(this);
    const onHeartbeat = this.scripts[ScriptHook.PlaceableOnHeartbeat];
    if(!onHeartbeat){ return; }
    onHeartbeat.run(this);
  }

  override triggerUserDefinedEvent(event: NWScriptEvent){
    this.runUserDefinedScript(event, this.scripts[ScriptHook.PlaceableOnUserDefined]);
  }

  /**
   * placeable EventHandler OnSpellCastAt — harmful engages caster only.
   */
  override triggerSpellCastAtEvent(event: NWScriptEvent){
    if(!(event instanceof NWScriptEvent)){ return; }

    const caster = event.getObject(0);
    const harmful = !!event.getInt(1);

    if(harmful && isCreature(caster)){
      this.assignHostileActor(caster);
      caster.broadcastCombatStateToParty();
      caster.setExcitedState(ExcitedDurationRow.SpellCast);
      caster.removeCombatInvisibilityEffects();
    }

    this.runSpellCastAtScript(event, this.scripts[ScriptHook.PlaceableOnSpellCastAt]);
  }

  override bindTrapTriggeredScript(nwscript: NWScriptInstance): ScriptHook | undefined {
    this.scripts[ScriptHook.PlaceableOnTrapTriggered] = nwscript;
    return ScriptHook.PlaceableOnTrapTriggered;
  }

  detachFromRoom(room: AreaRoom): void {
    if(!room) return;
    const index = room.placeables.indexOf(this);
    if(index >= 0){
      room.placeables.splice(index, 1);
      this.markCollisionBoundsDirty('room');
    }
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

  private isTransitioningAnimState(): boolean {
    const { currentAnimState } = this.animStateInfo;
    return currentAnimState === ModulePlaceableAnimState.OPEN_CLOSE || currentAnimState === ModulePlaceableAnimState.CLOSE_OPEN;
  }

  update(delta = 0){
    // Destroyed earlier this tick, or by a deferred DestroyObject in super.update.
    if(this.destroyed) return;

    super.update(delta);
    if(this.destroyed) return;
    matchNextHeardString(this);

    if(this.collisionManager.walkmesh){
      if(this.walkmeshMatrixDirty || (!this.isStatic() && this.movedSinceWalkmeshSync())){
        this.container?.updateMatrix();
        this.container?.updateMatrixWorld(!this.isStatic());
        this.syncWalkmeshMatrix();
      }
    }

    let inDialogAnimation = false;
    if(this.model instanceof GpuOdysseyModel){
      inDialogAnimation = updatePlaceableDialogAnimation(this, GameState.Mode);
      // Visibility comes from Area.syncObjectModelVisibility → updateModelVisibility
      // (VIS + frustum). Do not toggle model.visible from room visActive alone.
      // Static props still animate (a static corpse holds its dead pose); only
      // their container transform is frozen.
      if(this.model.visible){
        this.model.update(delta);
      }else if(isMultiplayerHost() && this.isTransitioningAnimState()){
        // A guest may be opening it out of the host's sight; what follows waits for the clip.
        this.model.animationManager.update(delta);
      }

      this.audioEmitter.setPosition(this.position.x, this.position.y, this.position.z);
    }

    this.action = this.actionQueue[0];
    // Action queue processed in aiUpdate

    // if(this.animState == ModulePlaceableAnimState.DEFAULT){
    // if(this.isOpen){
    // this.setAnimationState(ModulePlaceableAnimState.OPEN);
    // }else{
    // this.setAnimationState(ModulePlaceableAnimState.CLOSE);
    // }
    // }

    if(!(this.model instanceof GpuOdysseyModel) || inDialogAnimation)
      return;

    let currentAnimation = this.model.getAnimationName();
    if(this.playLeadIn(this.model)) return;
    if(!this.animStateInfo.currentAnimState) this.setAnimationState(ModulePlaceableAnimState.DEFAULT);
    if(this.animStateInfo.currentAnimState){
      let animation = this.animationConstantToAnimation(this.animStateInfo.currentAnimState);
      if(animation){
        if(currentAnimation != animation.name?.toLowerCase()){
          if(!this.animStateInfo.started){
            this.animStateInfo.started = true;
            const aLooping = (!animation.fireforget && animation.looping);
            this.getModel().playAnimation(animation.name?.toLowerCase(), aLooping, this.animStateInfo.speed ?? 1);
          }else{
            //Animation completed
            switch(this.animStateInfo.currentAnimState){
              case ModulePlaceableAnimState.OPEN_CLOSE:
                this.setAnimationState(ModulePlaceableAnimState.DEFAULT);
                this.triggerEvent(ModulePlaceableEvent.CLOSE_END);
              break;
              case ModulePlaceableAnimState.CLOSE_OPEN:
                this.setAnimationState(ModulePlaceableAnimState.OPEN);
                this.triggerEvent(ModulePlaceableEvent.OPEN_END);
              break;
              case ModulePlaceableAnimState.DAMAGE:
                this.setAnimationState(ModulePlaceableAnimState.CLOSE);
              break;
              default:
                this.setAnimationState(ModulePlaceableAnimState.DEFAULT);
              break;
            }
          }
        }
      }else{
        console.error('Animation Missing', this.getTag(), this.getName(), this.animState);
        this.setAnimationState(ModulePlaceableAnimState.DEFAULT);
      }
    }

  }

  getName(){
    return this.name;
  }

  /** The name over it while targeted. TSL adds that there is nothing in it. */
  getTargetName(): string {
    if(GameState.GameKey != GameEngineType.TSL || !this.hasInventory || this.getInventory().length) return this.getName();
    const strRef = Number(this.getAppearance()?.usesearch) ? STRREF_NOTHING : STRREF_EMPTY;
    return `${this.getName()} (${GameState.TLKManager.GetStringById(strRef)?.Value ?? ''})`;
  }

  getX(){
    return this.position.x;
  }

  getY(){
    return this.position.y;
  }

  getZ(){
    return this.position.z;
  }

  getBearing(){
    return this.bearing;
  }

  isLocked(){
    return this.locked;
  }

  setLocked(value: boolean){
    this.locked = value ? true : false;
  }

  requiresKey(){
    return this.keyRequired ? true : false;
  }

  getOpenState(){
    return this.state;
  }

  setOpenState(state: ModulePlaceableState){
    this.state = state;
    this.markCollisionBoundsDirty('state');
    if(this.state == ModulePlaceableState.OPEN || this.state == ModulePlaceableState.DEAD){
      this.openState = true;
    }else{
      this.openState = false;
    }
  }

  isStatic(){
    return this.static;
  }

  isUseable(){
    // Hidden bags are looted via the retained corpse shell, not direct select
    if(this.isBodyBag && !this.isBodyBagVisible) return false;
    // Static placeables are non-interactable (Bash / selection).
    return !!this.useable && !this.static;
  }

  setBodyBagVisible(visible: boolean){
    this.isBodyBagVisible = !!visible;
    if(this.container){
      this.container.visible = this.isBodyBagVisible;
    }
    if(this.model){
      this.model.visible = this.isBodyBagVisible;
    }
    this.markCollisionBoundsDirty('visibility');
  }

  /**
   * GetReticlePoint
   * corpses use rootdummy; others fall back to lookathook.
   */
  getReticleNode(){
    if(this.isCorpse && this.model?.rootdummy){
      return this.model.rootdummy;
    }
    return super.getReticleNode();
  }

  isOpen(){
    // : open or destroyed — Bash is suppressed for both.
    return this.openState || this.state == ModulePlaceableState.DEAD;
  }

  GetConversation(){
    return this.conversation;
  }

  getItemByTag(sTag = ''): Item {
    for(let i = 0; i < this.inventory.length; i++){
      let item = this.inventory[i];
      if(item.getTag().toLowerCase() == sTag.toLowerCase()){
        return item;
      }
    }
    return undefined;
  }

  getInventory(){
    return this.inventory;
  }

  getAppearance(): SWPlaceableAppearance {
    return this.placeableAppearance;
  }

  /**
   * The placeableobjsnds.2da row this placeable sounds like. K1: a loot bag
   * whose corpse still lies there sounds like a corpse being searched.
   */
  private getSoundRow(): number {
    if(
      GameState.GameKey !== GameEngineType.TSL && this.isBodyBag && !this.isBodyBagVisible &&
      this.area?.corpseCache?.hasSourceCreatureId(this.sourceCreatureId)
    ){
      return CORPSE_SOUND_ROW;
    }
    return this.getAppearance()?.soundapptype;
  }

  getObjectSounds(){
    let result = {"__rowlabel":-1,"label":"","armortype":"","opened":"****","closed":"****","destroyed":"****","used":"****","locked":"****"};
    const apppearance = this.getAppearance();
    if(!apppearance) return result;

    const soundIdx = this.getSoundRow();
    if(!isNaN(soundIdx) && soundIdx >= 0){
      const table = GameState.TwoDAManager.datatables.get('placeableobjsnds');
      if(table && typeof table.rows[soundIdx] !== 'undefined'){
        result = table.rows[soundIdx];
      }
    }
    return result;
  }

  playObjectSound(type: ModulePlaceableObjectSound){
    const objSounds = this.getObjectSounds();

    if(!this.audioEmitter){
      return;
    }

    switch(type){
      case ModulePlaceableObjectSound.OPENED:
        if(objSounds?.opened != '****'){
          this.audioEmitter.playSound(objSounds?.opened);
        }
      break;
      case ModulePlaceableObjectSound.CLOSED:
        if(objSounds?.closed != '****'){
          this.audioEmitter.playSound(objSounds?.closed);
        }
      break;
      case ModulePlaceableObjectSound.DESTROYED:
        if(objSounds?.destroyed != '****'){
          this.audioEmitter.playSound(objSounds?.destroyed);
        }
      break;
      case ModulePlaceableObjectSound.USED:
        if(objSounds?.used != '****'){
          this.audioEmitter.playSound(objSounds?.used);
        }
      break;
      case ModulePlaceableObjectSound.LOCKED:
        if(objSounds?.locked != '****'){
          this.audioEmitter.playSound(objSounds?.locked);
        }
      break;
    }
  }

  retrieveInventory(){
    const looted = this.inventory.slice();
    GameState.InventoryManager.acquireItems(this.inventory);
    this.itemsTaken(looted, GameState.PartyManager.party[0]);
  }

  /** These items have just left it. */
  itemsTaken(items: Item[], taker?: GameObject){
    for(const item of items){
      this.signalInventoryDisturbed(InventoryDisturbType.REMOVED, item, taker);
    }
    if(this.isCorpse && !this.inventory.length){
      this.useable = false;
    }
  }

  getModel(){
    return this.model;
  }

  /**
   * OnInventoryDisturbed: fires once per item that enters (ADDED) or leaves
   * (REMOVED) this placeable's inventory, with the item, the disturbance type
   * and the object that moved it readable from the script. The corpse pile
   * by the rancor in the Taris sewers watches for the synthesized odor this way.
   */
  signalInventoryDisturbed(type: InventoryDisturbType, item: Item, disturber?: GameObject){
    this.lastInventoryDisturbType = type;
    this.lastInventoryDisturbItem = item;
    this.lastDisturbed = disturber;
    const instance = this.scripts[ScriptHook.PlaceableOnInvDisturbed];
    if(instance){
      instance.lastDisturbed = disturber;
      instance.run(this);
    }
  }

  /** The sound that goes with leaving one lasting pose for another, if any. */
  /** Play the clip that leads into the new pose. True while it runs; a model without it goes straight on. */
  private playLeadIn(model: GpuOdysseyModel): boolean {
    const { leadIn, leadInStarted } = this.animStateInfo;
    if(!leadIn) return false;
    this.animStateInfo.leadInStarted = true;
    if(leadInStarted ? model.getAnimationName() === leadIn : model.playAnimation(leadIn, false)) return true;
    this.animStateInfo.leadIn = undefined;
    return false;
  }

  private getPoseChangeSound(from: ModulePlaceableAnimState, to: ModulePlaceableAnimState): ModulePlaceableObjectSound | undefined {
    if(from === to || this.isCorpse || !this.model) return undefined;
    if(to === ModulePlaceableAnimState.DEAD) return ModulePlaceableObjectSound.DESTROYED;
    const isSwitchPose = (state: ModulePlaceableAnimState) =>
      state === ModulePlaceableAnimState.ACTIVATE || state === ModulePlaceableAnimState.DEACTIVATE;
    const hasClip = (state: ModulePlaceableAnimState) => {
      const name = this.animationConstantToAnimation(state)?.name?.toLowerCase().trim();
      return !!name && !!this.model.odysseyAnimationMap?.has(name);
    };
    if(isSwitchPose(to)){
      return hasClip(to) ? ModulePlaceableObjectSound.USED : undefined;
    }
    if(to === ModulePlaceableAnimState.DEFAULT && isSwitchPose(from)){
      return hasClip(from) && hasClip(to) ? ModulePlaceableObjectSound.USED : undefined;
    }
    return undefined;
  }

  /** Rattle once if it stands closed, on a model that can. */
  shake(){
    if(this.animStateInfo.currentAnimState !== ModulePlaceableAnimState.CLOSE) return;
    const clip = this.animationConstantToAnimation(ModulePlaceableAnimState.DAMAGE)?.name?.toLowerCase();
    if(!clip || !this.model?.odysseyAnimations?.some((animation) => animation.name.toLowerCase() === clip)) return;
    this.setAnimationState(ModulePlaceableAnimState.DAMAGE);
  }

  setAnimationState(animState: ModulePlaceableAnimState = ModulePlaceableAnimState.DEFAULT){
    const leadIn = placeableLeadInRow(this.animStateInfo.currentAnimState, animState);
    this.animStateInfo.leadIn = leadIn === undefined
      ? undefined
      : GameState.SWRuleSet?.animationIdMap?.get(leadIn)?.name?.toLowerCase();
    this.animStateInfo.leadInStarted = false;
    this.animStateInfo.speed = 1;
    const sound = this.getPoseChangeSound(this.animStateInfo.currentAnimState, animState);
    if(sound !== undefined) this.playObjectSound(sound);
    this.animStateInfo.currentAnimState = animState;
    this.animState = animState;
    this.animStateInfo.lastAnimState = this.animState;
    this.animStateInfo.loop = false;
    this.animStateInfo.started = false;
    if(animState == ModulePlaceableAnimState.OPEN) this.animStateInfo.loop = true;
    if(animState == ModulePlaceableAnimState.DEFAULT) this.animStateInfo.loop = true;
    // Resting OPEN / DEAD sync openState for Bash gates.
    if(animState == ModulePlaceableAnimState.OPEN){
      this.setOpenState(ModulePlaceableState.OPEN);
    }else if(animState == ModulePlaceableAnimState.DEAD){
      this.setOpenState(ModulePlaceableState.DEAD);
    }
    if(this.model) this.model.stopAnimation();
  }

  triggerEvent(state: ModulePlaceableEvent){
    switch(state){
      case ModulePlaceableEvent.OPEN_START:
        this.setOpenState(ModulePlaceableState.OPEN);
        this.playObjectSound(ModulePlaceableObjectSound.OPENED);
      break;
      case ModulePlaceableEvent.OPEN_END:
        if(!isMultiplayerGuest() && this.isContainer()){
          const user = this.openingFor ?? this.lastUsedBy;
          if(isRemotelyPlayed(user)){
            openRemoteContainer(user as Creature, this);
          }else{
            GameState.MenuManager.MenuContainer.AttachContainer(this);
            GameState.MenuManager.MenuContainer.open();
          }
          this.scripts[ScriptHook.PlaceableOnOpen]?.run(this);
        }
        if(this.openingFor){
          const user = this.openingFor;
          this.openingFor = undefined;
          this.runUsedScript(user);
        }
        // Settle pose: deferred static-chart rebake (animated parts stay nearest-lit).
      break;
      case ModulePlaceableEvent.CLOSE_START:
        this.setOpenState(ModulePlaceableState.CLOSED);
        this.playObjectSound(ModulePlaceableObjectSound.CLOSED);
      break;
      case ModulePlaceableEvent.CLOSE_END:
        this.scripts[ScriptHook.PlaceableOnClosed]?.run(this)
      break;
    }
  }

  /** Who set off the opening under way; OnUsed runs for them once it ends. */
  private openingFor?: GameObject;

  /** Holds things to take. Corpse bags count while something is left in them. */
  private isContainer(): boolean {
    return this.hasInventory || (this.isCorpse && this.inventory.length > 0);
  }

  private isOnShow(): boolean {
    const menu = GameState.MenuManager?.MenuContainer;
    return menu?.container === this && !!menu.isVisible?.();
  }

  private runUsedScript(user: GameObject){
    this.lastUsedBy = user;
    this.scripts[ScriptHook.PlaceableOnUsed]?.run(this);
  }

  /**
   * Only containers have a lock to beat and a lid to open, and only the
   * character the player controls gets to see inside. Anything else just runs
   * its OnUsed script, which does the rest.
   */
  use(object: GameObject){
    if(!this.isContainer()){
      this.runUsedScript(object);
      return;
    }

    this.attemptUnlockWithKey(object);
    if(this.isLocked()){
      reportLocked(object, this);
      this.runUsedScript(object);
      return;
    }

    const isRemote = isRemotelyPlayed(object);
    if(object !== GameState.PartyManager.getCurrentPlayer() && !isRemote){
      this.playObjectSound(ModulePlaceableObjectSound.OPENED);
      this.runUsedScript(object);
      return;
    }

    if(!isRemote && this.isOnShow()) return;
    this.openingFor = object;
    if(this.isBodyBag){
      // Body bags (often hidden under KeepCorpse, or used before EventSpawnBodyBag
      // loads the model) skip open anim — open inventory immediately.
      this.setOpenState(ModulePlaceableState.OPEN);
      this.triggerEvent(ModulePlaceableEvent.OPEN_END);
    }else{
      this.swingOpen();
    }
  }

  /** Play the opening, then show the contents. */
  private swingOpen(){
    if(!this.isOpen() && (this.state == ModulePlaceableState.CLOSED || this.state == ModulePlaceableState.DEFAULT)){
      this.setAnimationState(ModulePlaceableAnimState.CLOSE_OPEN);
      this.triggerEvent(ModulePlaceableEvent.OPEN_START);
    }else{
      this.setAnimationState(ModulePlaceableAnimState.OPEN);
      this.triggerEvent(ModulePlaceableEvent.OPEN_END);
    }
  }

  attemptUnlockWithKey(object: GameObject){
    // A key tag opens the lock for whoever carries the key, Key Required or
    // not (both games).
    if(!this.isLocked() || !this.keyName.length){ return; }
    const keyItem = findKeyForLock(object, this.keyName);
    if(keyItem){
      // A key opens it quietly: no OnUnlock script and nothing said.
      this.locked = false;
      sendFeedbackTo(object, FEEDBACK_KEY_USED);
      if(this.autoRemoveKey){
        removeUsedKey(object, keyItem);
      }
    }
  }

  lock(object: GameObject){
    if(this.locked){ return; }
    this.locked = true;
    this.lastLockedBy = object;

    const instance = this.scripts[ScriptHook.PlaceableOnLock];
    if(!instance){ return; }
    instance.run(this);
  }

  unlock(object: GameObject){
    if(!this.locked){ return; }
    this.locked = false;
    this.lastUnlockedBy = object;

    const instance = this.scripts[ScriptHook.PlaceableOnUnlock];
    if(!instance){ return; }
    instance.run(this);
  }

  close(object: GameObject){
    if(this.destroyed) return;
    this.lastObjectClosed = object;
    // One that goes away when empty does so on closing, however it was closed;
    // its OnClosed script still runs first.
    if(this.dieWhenEmpty && this.hasInventory && this.isOpen() && !this.inventory.length){
      this.useable = false;
      this.triggerEvent(ModulePlaceableEvent.CLOSE_START);
      this.triggerEvent(ModulePlaceableEvent.CLOSE_END);
      this.destroy();
      return;
    }
    if(this.isOpen() && this.state == ModulePlaceableState.OPEN){
      this.setAnimationState(ModulePlaceableAnimState.OPEN_CLOSE);
      this.triggerEvent(ModulePlaceableEvent.CLOSE_START);
    }else{
      this.setAnimationState(ModulePlaceableAnimState.CLOSE);
      this.triggerEvent(ModulePlaceableEvent.CLOSE_END);
    }
  }

  load(){
    this.seedResRefsFromTemplate();
    if(this.getTemplateResRef()){
      const merged = GameObjectLoadPipeline.mergeBlueprint(this.template, {
        refField: 'TemplateResRef',
        resourceKey: 'utp',
        runtimeResRef: this.getTemplateResRef(),
      });
      if(!merged){
        console.error('Failed to load Placeable template');
      }
      if(this.template instanceof GFFObject){
        this.initProperties();
        this.loadInventory();
        this.loadScripts();
      }
    }else{
      this.initProperties();
      this.loadInventory();
      this.loadScripts();
    }
  }

  async loadModel(): Promise<GpuOdysseyModel> {
    const modelName = this.getAppearance().modelname.replace(/\0[\s\S]*$/g,'').toLowerCase();
    try {
      const mdl = await MDLLoader.loader.load(modelName);
      // Always lit (the runtime lightmap bake takes over once it applies) and casting shadows.
      const plc = await GameModels.create(mdl, {
        context: this.context,
        castShadow: true,
        lighting: true,
        tint: getModelTint(this, String(this.getName() ?? '')),
        envMapOverride: 'DEFAULT',
      });

      if(this.model instanceof GpuOdysseyModel){
        this.model.removeFromParent();
        try{ this.model.dispose(); }catch(e){}
      }

      this.model = plc;
      this.model.userData.gameObject = this;
      this.model.name = modelName;

      this.container.add(this.model);
      this.markCollisionBoundsDirty('model');

      this.model.disableMatrixUpdate();
      // Static props: freeze container; dirty flush on placement / open state.
      if(this.isStatic()){
        freezeWorldContainer(this.container);
      }
      const shadowSize = this.getAppearance()?.shadowsize ?? 1;
      void this.applyShadowBlob(GameObject.shadowBlobResRefFromPlaceableShadowSize(shadowSize));

      // Queue bake for late spawns; area load finishes with bakeArea.
    }catch(e){
      console.error(e);
    }

    return this.model;
  }

  loadScripts (){
    const scriptKeys = [
      ScriptHook.PlaceableOnClosed,
      ScriptHook.PlaceableOnDamaged,
      ScriptHook.PlaceableOnDeath,
      ScriptHook.PlaceableOnDialog,
      ScriptHook.PlaceableOnDisarm,
      ScriptHook.PlaceableOnEndDialogue,
      ScriptHook.PlaceableOnFailToOpen,
      ScriptHook.PlaceableOnHeartbeat,
      ScriptHook.PlaceableOnInvDisturbed,
      ScriptHook.PlaceableOnLock,
      ScriptHook.PlaceableOnMeleeAttacked,
      ScriptHook.PlaceableOnOpen,
      ScriptHook.PlaceableOnSpellCastAt,
      ScriptHook.PlaceableOnTrapTriggered,
      ScriptHook.PlaceableOnUnlock,
      ScriptHook.PlaceableOnUsed,
      ScriptHook.PlaceableOnUserDefined,
    ];

    this.hydrateScriptResRefsFromTemplate(scriptKeys);
    applyTrapTableScript(this, ScriptHook.PlaceableOnTrapTriggered);
    this.bindScriptsFromResRefs(scriptKeys, 'Placeable.loadScripts');
  }

  loadInventory(){
    const inventory = (this as any)._pendingInventoryEntries as NestedItemEntry[] | undefined;
    (this as any)._pendingInventoryEntries = undefined;
    if(!inventory){ return; }
    for(let i = 0; i < inventory.length; i++){
      this.loadItem(GFFObject.FromStruct(inventory[i].struct));
    }
  }

  loadItem( template: GFFObject){
    let item = new GameState.Module.Area.Item(template);
    item.initProperties();
    if(!item.load()){
      item.destroy();
      return undefined;
    }
    return this.addItem(item);
  }

  /**
   * PWK LocalToWorld: T(pos) * R * T(header.position). Verts stay file-local.
   */
  /** Pose the walkmesh was last synced at; NaN until the first sync. */
  private walkmeshSyncedAt = [NaN, NaN, NaN, NaN, NaN, NaN];

  /** Whether position or rotation changed since the walkmesh was last synced. */
  private movedSinceWalkmeshSync(): boolean {
    const a = this.walkmeshSyncedAt, p = this.position, r = this.rotation;
    return a[0] !== p.x || a[1] !== p.y || a[2] !== p.z || a[3] !== r.x || a[4] !== r.y || a[5] !== r.z;
  }

  syncWalkmeshMatrix(): void {
    const wok = this.collisionManager?.walkmesh;
    if(!wok){ return; }
    const a = this.walkmeshSyncedAt, p = this.position, r = this.rotation;
    a[0] = p.x; a[1] = p.y; a[2] = p.z; a[3] = r.x; a[4] = r.y; a[5] = r.z;
    composeObjectWalkmeshLocalToWorld(
      wok.matrixWorld,
      this.position,
      this.rotation,
      wok.header?.position,
    );
    wok.mat4.copy(wok.matrixWorld);
    this.walkmeshMatrixDirty = false;
  }

  async loadWalkmesh(resRef = ''): Promise<OdysseyWalkMesh> {
    try{
      const buffer = await ResourceLoader.loadResource(ResourceTypes['pwk'], resRef);
      const walkmesh = new OdysseyWalkMesh(new BinaryReader(buffer));
      walkmesh.name = resRef;
      walkmesh.gameObject = this;
      this.collisionManager.setWalkmesh(walkmesh);
      // Keep verts in BWM local space; syncWalkmeshMatrix applies pose + header.position.
      this.syncWalkmeshMatrix();
      this.markCollisionBoundsDirty('walkmesh');

      return walkmesh;
    }catch(e){
      // Many placeables (incl. body bags) have no.pwk — empty mesh is fine
      const walkmesh = new OdysseyWalkMesh();
      walkmesh.name = resRef;
      walkmesh.gameObject = this;
      this.collisionManager.setWalkmesh(walkmesh);
      this.markCollisionBoundsDirty('walkmesh');

      return this.collisionManager.walkmesh;
    }
  }

  initProperties(){
    const needsRegister = !this.initialized;
    const runtime = getDefaultRuntimeContext();
    placeableSerializer.deserialize(this, this.template, runtime.toDeserializeContext());

    const conversationResRef = (this as any)._conversationResRef;
    if(conversationResRef){
      this.deferConversation(conversationResRef);
    }

    this.faction = GameState.FactionManager.factions.get(this.factionId);
    try{
      this.placeableAppearance = GameState.AppearanceManager.GetPlaceableAppearanceById(this.appearance);
    }catch(e){
      console.error(e);
    }
    if(this.portraitId){
      this.portrait = runtime.getSWRuleSet?.()?.portraits?.[this.portraitId];
    }

    for(let i = 0; i < this.effects.length; i++){
      const effect = this.effects[i];
      effect.setAttachedObject(this);
      effect.loadModel();
    }

    if((this.hardness | 0) > 0 && !this.effects.some(e => e.type === GameEffectType.EffectDamageResistance)){
      const eDamageResist = new GameEffectFactory.EffectDamageResistance();
      eDamageResist.setSubTypeUnMasked(GameEffectDurationType.PERMANENT);
      eDamageResist.setSkipOnLoad(true);
      eDamageResist.setInt(0, 0x3FFF);
      eDamageResist.setInt(1, this.hardness | 0);
      eDamageResist.setIsExposed(false);
      this.addEffect(eDamageResist);
    }


    if(needsRegister){
      runtime.register(this);
    }
    this.initialized = true;
  }

  /**
   * Set the facing
   * @param facing
   * @param instant
   */
  setFacing(facing = 0, instant = false, speed?: number){
    super.setFacing(facing, instant, speed as any);
  }

  /**
   * Set the position
   */
  setPosition(x: Vector3|number = 0, y = 0, z = 0){
    super.setPosition(x as any, y, z);
  }

  destroy(): void {
    // SpawnBodyBag accepts placeables with items when destroyable
    if(!this.isBodyBag && this.isDestroyable){
      this.spawnBodyBag();
    }
    // Unlink KeepCorpse shell → bag (does not evict the shell from the cache)
    if(this.isBodyBag && this.sourceCreatureId){
      const source = GameState.GameObjectManager.GetObjectById(this.sourceCreatureId);
      if(isCreature(source)){
        const creature = source as Creature;
        if(creature.bodyBagObjectId === this.id){
          creature.bodyBagObjectId = 0;
        }
      }
    }
    super.destroy();
    if(this.area) this.area.detachObject(this);

    while(this.inventory.length){
      const item = this.inventory[0];
      if(item){
        item.destroy();
      }
      this.inventory.splice(0, 1);
    }

  }

  /**
   * Spawn a body bag from this placeable's inventory (placeable SpawnBodyBag).
   */
  spawnBodyBag(): number {
    if(this.isBodyBag) return GameObjectConstant.OBJECT_INVALID;
    if(!this.isDestroyable) return GameObjectConstant.OBJECT_INVALID;
    if(!this.inventory.length) return GameObjectConstant.OBJECT_INVALID;
    return Placeable.spawnBodyBagFrom(this, this.bodyBag || 0);
  }

  save(){
    const gff = placeableSerializer.serialize(this);
    this.template = gff;
    return gff;
  }

  /**
   * Placeables resolve their own anim-state map first, then fall through to
   * creature ServerToClientAnimation (placeables can play creature clips).
   */
  animationConstantToAnimation( animation_constant = 10000 ): SWAnimation | undefined {
    return resolvePlaceableAnimation(animation_constant, GameState.SWRuleSet.animationIdMap)
      ?? resolveCreatureAnimation(
        animation_constant,
        this.getAnimationResolveContext(),
        GameState.SWRuleSet.animations,
      );
  }

  getFortitudeSave(){
    return combineSavingThrow(this.fort, getSavingThrowEffectBonus(this, 1));
  }

  getReflexSave(){
    return combineSavingThrow(this.ref, getSavingThrowEffectBonus(this, 2));
  }

  getWillSave(){
    return combineSavingThrow(this.will, getSavingThrowEffectBonus(this, 3));
  }

  fortitudeSave(nDC = 0, _nSaveType = 0, _oVersus: GameObject = undefined){
    return rollSavingThrow(this.fort, nDC, Dice.roll(1, DiceType.d20));
  }

  reflexSave(nDC = 0, _nSaveType = 0, _oVersus: GameObject = undefined){
    return rollSavingThrow(this.ref, nDC, Dice.roll(1, DiceType.d20));
  }

  willSave(nDC = 0, _nSaveType = 0, _oVersus: GameObject = undefined){
    return rollSavingThrow(this.will, nDC, Dice.roll(1, DiceType.d20));
  }

  private getAnimationResolveContext(): CreatureAnimationContext {
    return {
      simple: this.isSimpleCreature(),
      injured: this.isInjured(),
      poisoned: this.isPoisoned(),
      diseased: this.isDiseased(),
      weaponType: this.getCombatAnimationWeaponType(),
      gameKey: GameState.GameKey,
    };
  }

  static GenerateTemplate(){
    let template = new GFFObject();
    template.FileType = 'UTP ';

    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'AnimationState') );
    template.RootNode.addField( new GFFField(GFFDataType.DWORD, 'Appearance') );
    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'AutoRemoveKey') );
    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'BodyBag') );
    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'CloseLockDC') );
    template.RootNode.addField( new GFFField(GFFDataType.CEXOSTRING, 'Comment') );
    template.RootNode.addField( new GFFField(GFFDataType.RESREF, 'Conversation') );
    template.RootNode.addField( new GFFField(GFFDataType.SHORT, 'CurrentHP') );
    template.RootNode.addField( new GFFField(GFFDataType.CEXOLOCSTRING, 'Description') );
    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'DisarmDC') );
    template.RootNode.addField( new GFFField(GFFDataType.DWORD, 'Faction') );
    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'Fort') );
    template.RootNode.addField( new GFFField(GFFDataType.SHORT, 'HP') );
    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'Hardness') );
    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'HasInventory') );
    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'Interruptable') );
    template.RootNode.addField( new GFFField(GFFDataType.CEXOSTRING, 'KeyName') );
    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'KeyRequired') );
    template.RootNode.addField( new GFFField(GFFDataType.CEXOLOCSTRING, 'LocName') );
    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'Lockable') );
    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'Locked') );
    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'Min1HP') );
    template.RootNode.addField( new GFFField(GFFDataType.RESREF, 'OnClosed') );
    template.RootNode.addField( new GFFField(GFFDataType.RESREF, 'OnDamaged') );
    template.RootNode.addField( new GFFField(GFFDataType.RESREF, 'OnDeath') );
    template.RootNode.addField( new GFFField(GFFDataType.RESREF, 'OnDisarm') );
    template.RootNode.addField( new GFFField(GFFDataType.RESREF, 'OnEndDialogue') );
    template.RootNode.addField( new GFFField(GFFDataType.RESREF, 'OnHeartbeat') );
    template.RootNode.addField( new GFFField(GFFDataType.RESREF, 'OnInvDisturbed') );
    template.RootNode.addField( new GFFField(GFFDataType.RESREF, 'OnLock') );
    template.RootNode.addField( new GFFField(GFFDataType.RESREF, 'OnMeleeAttacked') );
    template.RootNode.addField( new GFFField(GFFDataType.RESREF, 'OnOpen') );
    template.RootNode.addField( new GFFField(GFFDataType.RESREF, 'OnSpellCastAt') );
    template.RootNode.addField( new GFFField(GFFDataType.RESREF, 'OnTrapTriggered') );
    template.RootNode.addField( new GFFField(GFFDataType.RESREF, 'OnUnlock') );
    template.RootNode.addField( new GFFField(GFFDataType.RESREF, 'OnUsed') );
    template.RootNode.addField( new GFFField(GFFDataType.RESREF, 'OnUserDefined') );
    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'OpenLockDC') );
    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'PaletteId') );
    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'PartyInteract') );
    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'Plot') );
    template.RootNode.addField( new GFFField(GFFDataType.WORD, 'PortraidId') );
    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'Ref') );
    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'Static') );
    template.RootNode.addField( new GFFField(GFFDataType.CEXOSTRING, 'Tag') );
    template.RootNode.addField( new GFFField(GFFDataType.RESREF, 'TemplateResRef') );
    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'TrapDetectDC') );
    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'TrapDetactable') );
    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'TrapDisarmable') );
    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'TrapFlag') );
    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'TrapOneShot') );
    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'TrapType') );
    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'Type') );
    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'Useable') );
    template.RootNode.addField( new GFFField(GFFDataType.BYTE, 'Will') );

    return template;
  }

  static FromBodyBag(bodyBag: SWBodyBag, bodyBagRowId: number = 0){
    const placeable = new Placeable();
    placeable.bodyBag = bodyBagRowId;
    placeable.appearance = bodyBag.appearance >= 0 ? bodyBag.appearance : 0;
    placeable.locName = new CExoLocString(bodyBag.name);
    placeable.name = placeable.locName.getValue() || 'Body Bag';
    placeable.tag = 'Body Bag';
    placeable.hp = 15;
    placeable.currentHP = 15;
    placeable.hardness = 5;
    placeable.fort = 16;
    // : has_inventory = !is_corpse; plot = !is_corpse; dieWhenEmpty for non-corpse bags
    placeable.hasInventory = !bodyBag.corpse;
    placeable.isCorpse = !!bodyBag.corpse;
    placeable.min1HP = true;
    placeable.partyInteract = true;
    placeable.isBodyBag = true;
    placeable.dieWhenEmpty = !bodyBag.corpse;
    placeable.plot = !bodyBag.corpse;
    placeable.useable = true;
    placeable.locked = false;
    placeable.lockable = false;
    try{
      placeable.placeableAppearance = GameState.AppearanceManager.GetPlaceableAppearanceById(placeable.appearance);
    }catch(e){}
    return placeable;
  }

  /**
   * Create a body-bag placeable from a creature or placeable, move droppable loot,
   * and schedule EventSpawnBodyBag (~500ms) to place it in the area.
   * @param placeableAppearance Optional GetBodyBagAppearance override.
   */
  static spawnBodyBagFrom(
    source: GameObject,
    bodyBagRowId: number = 0,
    rule?: SWBodyBag,
    placeableAppearance?: number
  ): number {
    if(!source || !GameState.module) return GameObjectConstant.OBJECT_INVALID;
    const area = source.area;
    if(!area) return GameObjectConstant.OBJECT_INVALID;

    let bagRule = rule || GameState.SWRuleSet?.bodyBags?.[bodyBagRowId];
    if(!bagRule){
      bagRule = new SWBodyBag();
      bagRule.id = bodyBagRowId;
      bagRule.appearance = 3;
      bagRule.name = 38151;
      bagRule.corpse = 0;
    }
    // GetBodyBagAppearance: **** / missing → backpack placeable (3)
    const appearanceId = (placeableAppearance != null && placeableAppearance > 0)
      ? placeableAppearance
      : (bagRule.appearance > 0 ? bagRule.appearance : 3);
    if(bagRule.appearance !== appearanceId){
      bagRule = Object.assign(new SWBodyBag(), bagRule, { appearance: appearanceId });
    }

    const placeable = Placeable.FromBodyBag(bagRule, bodyBagRowId);
    placeable.position.copy(source.position);
    placeable.rotation.copy(source.rotation);
    placeable.bearing = source.getFacing?.() ?? source.rotation.z;
    if(isCreature(source)){
      placeable.sourceCreatureId = source.id;
    }
    // Visible by default; KeepCorpse shells hide ordinary bags after spawn
    placeable.isBodyBagVisible = true;
    GameState.GameObjectManager.RegisterObject(placeable);
    placeable.acquireItemsFromObject(source, true);

    // : corpse bags with no items clear useable; keep has_inventory = !corpse
    if(bagRule.corpse){
      placeable.useable = placeable.inventory.length > 0;
    }

    if(!placeable.inventory.length && !bagRule.corpse){
      GameState.GameObjectManager.RemoveObject(placeable);
      return GameObjectConstant.OBJECT_INVALID;
    }

    // Attach to area immediately so save/reload always has the authoritative bag
    area.attachObject(placeable);

    const future = GameState.module.timeManager.getFutureTimeFromSeconds(0.5);
    const event = new GameState.GameEventFactory.EventSpawnBodyBag();
    event.bodyBagId = placeable.id;
    event.position.copy(placeable.position);
    event.setCaller(source);
    event.setObject(area as any);
    event.setDay(future.pauseDay);
    event.setTime(future.pauseTime);
    GameState.module.addEvent(event);

    return placeable.id;
  }

  /**
   * Transfer inventory (and a creature's equipment and gold) from a creature or
   * placeable. Only creatures hold back undroppable items: a destroyed container
   * passes on everything it held.
   */
  acquireItemsFromObject(source: GameObject, droppableOnly: boolean = true){
    if(!source) return 0;
    let transferred = 0;
    if(!isCreature(source)) droppableOnly = false;

    if(isCreature(source)){
      const creature = source as Creature;
      const slots = Object.keys(creature.equipment) as (keyof typeof creature.equipment)[];
      for(let i = 0; i < slots.length; i++){
        const key = slots[i];
        const item = creature.equipment[key] as Item;
        if(!item) continue;
        if(droppableOnly && !item.isDropable()) continue;
        // Straight from the slot into the bag, not by way of the creature's own.
        item.removingFromPossessor = true;
        try{ item.onUnEquip?.(creature); }catch(e){}
        item.removingFromPossessor = false;
        try{
          item.model?.parent?.remove(item.model);
        }catch(e){}
        (creature.equipment as any)[key] = undefined;
        this.addItem(item);
        transferred++;
      }
    }

    const inv = source.inventory ? source.inventory.slice() : [];
    for(let i = 0; i < inv.length; i++){
      const item = inv[i] as Item;
      if(!item) continue;
      if(droppableOnly && !item.isDropable()) continue;
      const idx = source.inventory.indexOf(item);
      if(idx >= 0) source.inventory.splice(idx, 1);
      this.addItem(item);
      transferred++;
    }

    const gold = typeof (source as any).gold === 'number' ? (source as any).gold : 0;
    if(gold > 0){
      const credits = Item.FromResRef('g_i_credits001');
      if(credits){
        credits.setStackSize(gold);
        this.addItem(credits);
        (source as any).gold = 0;
        transferred++;
      }
    }

    return transferred;
  }

  /**
   * Attach this placeable into the given area and load its model / walkmesh.
   * Matches Area.loadPlaceables — add `container` (not bare model) so
   * the model stays parented with the correct world transform.
   */
  /**
   * Attach/load model into the area. Idempotent — safe after immediate attachObject
   * and on EventSpawnBodyBag / reload.
   */
  async placeInArea(area: Area){
    if(!area || this.destroyed) return;
    area.attachObject(this);
    GameState.GameObjectManager.RegisterObject(this);

    // After reload there is never a KeepCorpse shell — show the bag
    if(this.isBodyBag && !this.isBodyBagVisible){
      const hasShell = area.corpseCache?.hasSourceCreatureId(this.sourceCreatureId);
      if(!hasShell){
        this.isBodyBagVisible = true;
      }
    }

    // Ensure appearance resolved (bodybag **** → backpack fallback already applied)
    if(!this.placeableAppearance){
      try{
        this.placeableAppearance = GameState.AppearanceManager.GetPlaceableAppearanceById(
          this.appearance || 3
        );
      }catch(e){
        console.error('Body bag appearance resolve failed', this.appearance, e);
        return;
      }
    }
    if(!this.placeableAppearance?.modelname){
      console.error('Body bag missing placeable appearance', this.appearance);
      return;
    }

    // Already loaded into the scene
    if(this.model && this.container.parent === GameState.group.placeables){
      this.setBodyBagVisible(this.isBodyBagVisible);
      return;
    }

    const model = await this.loadModel();
    if(!model || this.destroyed){
      if(!model) console.error('Body bag loadModel failed', this.appearance, this.tag);
      return;
    }

    model.userData.gameObject = this;
    model.hasCollision = true;
    model.userData.tag = this.getTag();
    // /area load path: container carries world transform (position === container.position)
    if(this.container.parent !== GameState.group.placeables){
      GameState.group.placeables.add(this.container);
    }
    this.setBodyBagVisible(this.isBodyBagVisible);

    try{
      const pwk = await this.loadWalkmesh(model.name);
      model.userData.walkmesh = pwk;
    }catch(e){}

    this.getCurrentRoom();
    this.markCollisionBoundsDirty('placement');
    this.computeBoundingBox?.();
    this.room?.markCollisionPlaceablesDirty?.();
    this.onSpawn(false);
  }
}
