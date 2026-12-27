import { isSceneNode } from "@engine/render/sceneNode";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { AutoPauseState } from '@engine/enums/engine/AutoPauseState';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { ModuleCreatureAnimState } from '@core/enums/module/ModuleCreatureAnimState';
import { GameObjectConstant } from '@core/enums/module/GameObjectConstant';
import { ScriptHook } from '@core/enums/module/ScriptHook';
import { SSFType } from '@core/enums/resource/SSFType';
import { BitWise } from '@core/utility/BitWise';
import { SWBodyBag } from '@engine/rules/SWBodyBag';
import { Placeable } from '@engine/module/Placeable';
import type { Encounter } from '@engine/module/encounter/Encounter';
import { GameState } from '@engine/runtime/GameState';
import type { Creature } from '@engine/module/creature/Creature';
import type { Item } from '@engine/module/Item';
import { GameObject } from '@engine/module/game-object/GameObject';
import { isEncounter } from '@engine/module/guards/isEncounter';
import { isPlaceable } from '@engine/module/guards/isPlaceable';
import { chooseCorpsePose, holdCorpsePose, isCorpsePose, isDeadAmbient, isDeathPose } from '@engine/module/creature/deathPose';
import { applyDeathExperience } from '@engine/module/creature/deathExperience';
import {
  getDefaultRuntimeContext,
  type GameObjectRuntimeContext,
} from '@engine/runtime/context';

/** tutorial.2da row: companions get up after the fight, losing everyone ends the game. */
const TUTORIAL_PARTY_MEMBER_DOWN = 15;

export class CreatureDeathCorpseService {
  constructor(
    private readonly host: Creature,
    private readonly runtime: GameObjectRuntimeContext = getDefaultRuntimeContext(),
  ) {}

  /**
   * Per-frame death / get-up transition for living recovery and freshly-dead creatures.
   * Ordered before dialog animation in Creature.update.
   */
  updateDeathTransition(){
    // Scripted defeat (e.g. k_ptar_dueler_ud ActionPlayAnimation(DEAD, …, 360))
    // must hold the corpse pose on living Min1HP/plot NPCs. Only auto get-up
    // when recovering from a real death (deathAnimationPlayed from DIE→DEAD).
    if(
      !this.host.isDead() &&
      this.host.deathAnimationPlayed &&
      isCorpsePose(this.host.animationState.index)
    ){
      this.host.deathAnimationPlayed = false;
      // Gets up out of whichever pose it holds first.
      this.host.setAnimationState(ModuleCreatureAnimState.PAUSE);
    }

    if(!this.host.isDead()){
      return;
    }

    this.host.getUpAnimationPlayed = false;
    if(this.host.deathStarted && !isDeathPose(this.host.animationState.index)){
      holdCorpsePose(this.host);
      this.host.deathAnimationPlayed = true;
    }
    if(!this.host.deathStarted){
      this.host.deathAnimationPlayed = false;
      this.host.deathStarted = true;
      this.host.clearAllActions();
      this.host.combatData.lastKiller = this.host.combatData.lastDamager;
      this.host.onDeath();
      this.host.playAppearanceDeathVFX();
      this.host.playSoundSet(SSFType.DEAD);
      this.host.resetOverlayAnimationState();
    }
  }

  /** Fall into the pose the creature dies in. */
  playDeathAnimation(){
    const pose = chooseCorpsePose(this.host);
    this.host.setAnimationState(pose);
    // The prone fall runs on into its corpse pose by itself.
    if(pose === ModuleCreatureAnimState.DEAD_PRONE) this.host.deathAnimationPlayed = true;
  }

  /**
   * A creature saved after it died lies where it was. It does not die again:
   * no fall, no OnDeath script and no second share of experience.
   */
  restoreCorpse(): boolean {
    if(!isDeadAmbient(this.host.ambientAnimState) || !this.host.isDead()) return false;
    this.host.deathStarted = true;
    this.host.deathAnimationPlayed = true;
    holdCorpsePose(this.host);
    this.scheduleDestroyAsCorpse();
    return true;
  }

  onDeath(bodyStays = false){
    if((this.runtime.getParty?.() ?? [])[0] === this.host){
      GameState.MenuManager?.CancelPopUps?.();
    }

    this.host.weaponPowered(false);

    // Kill experience is awarded before the OnDeath script runs.
    if(!bodyStays) applyDeathExperience(this.host);

    // The round ends with its fighter, which lets go of whoever it held in a duel.
    this.host.combatRound?.endCombatRound({ skipQueueAttackActions: true });

    const nwscript = this.host.scripts[ScriptHook.CreatureOnDeath];
    if(nwscript){
      nwscript.run(this.host);
    }

    // Before the effects go: one that holds the creature down decides how it falls.
    this.playDeathAnimation();

    // effect apply → RemoveFromActiveCreatureCount(..., 0)
    this.host.unlinkFromEncounter(false);

    // effect apply strips combat/buff VFX before corpse schedule (else willDestroy
    // / KeepCorpse skips effect updates and leaves frozen emitters in the world).
    this.host.clearEffectsOnDeath();

    // SetAutoPaused Party Killed when a party member dies (not full wipe)
    if((this.runtime.getParty?.() ?? []).indexOf(this.host) >= 0){
      GameState.GameOverManager?.NotifyPartyMemberDeath?.(this.host);
      // Pass AL — Mod_OnPlrDeath / GetLastPlayerDied
      GameState.module?.notifyPlayerDied?.(this.host);
      if((this.runtime.getParty?.() ?? []).length > 1) GameState.TutorialManager?.showWindow?.(TUTORIAL_PARTY_MEMBER_DOWN);
      const anyAlive = (this.runtime.getParty?.() ?? []).some((pm) => pm && pm !== this.host && !pm.isDead());
      if(anyAlive){
        GameState.AutoPauseManager.SignalAutoPauseEvent(AutoPauseState.PartyMemberKilled);
        if(GameState.PartyManager.party[0] === this.host) GameState.PartyManager.SwitchToNextLivingMember();
      }
    }

    // effect apply: GetDeadTemp (party + HP≤0) skips DestroyObjectDelay / KeepCorpse.
    // Dead PMs stay until TempDeath resurrection or party wipe — do not bag them.
    if(!bodyStays) this.host.scheduleDestroyAsCorpse();
    return true;
  }

  getDeadTemp(): boolean {
    if(!this.host.isPartyMember()) return false;
    return this.host.getHP() < 1;
  }

  scheduleDestroyAsCorpse(){
    if(!this.host.isDestroyable) return;
    if(this.host.destroyed || this.host.serverDestroyed || this.host.isRetainedCorpse) return;
    // GetDeadTemp branch — no event 0xb / KeepCorpse for live party members
    if(this.host.isPartyMember()) return;
    // Re-apply after OnDeath DestroyObject(OBJECT_SELF) defaults so bare willDestroy
    // with delay 0 does not skip DestroyObjectDelay / FadeDelayOnDeath.
    if(this.host.corpseDestroyScheduled) return;

    const destroyDelayRaw = this.host.creatureAppearance?.destroyobjectdelay;
    const destroyDelay = (typeof destroyDelayRaw === 'number' && destroyDelayRaw >= 0)
      ? destroyDelayRaw
      : 3.0;

    // FadeDelayOnDeath INT ms when present: hold that long after the destroy
    // event, then fade out over two seconds. Missing → KeepCorpse (client shell).
    const fadeDelayOnDeath = this.host.creatureAppearance?.fadedelayondeath;
    const hasFadeDelayOnDeath = typeof fadeDelayOnDeath === 'number' && fadeDelayOnDeath >= 0;
    this.host.keepCorpseOnDestroy = !hasFadeDelayOnDeath;

    this.host.corpseDestroyScheduled = true;
    this.host.setWillDestroy(true);
    if(this.host.keepCorpseOnDestroy){
      // Wait DestroyObjectDelay, then enter retained shell (no opacity fade)
      this.host.setNoFadeOnDestroy(true);
      this.host.setFadeOutTime(0);
      this.host.setDelayUntilFade(destroyDelay);
      this.host.setDelayUntilDestroy(destroyDelay);
    }else{
      this.host.setNoFadeOnDestroy(false);
      this.host.setFadeOutTime(fadeDelayOnDeath / 1000);
      this.host.setDelayUntilFade(destroyDelay);
      this.host.setDelayUntilDestroy(destroyDelay);
    }
  }

  updateCorpsePendingDestroy(delta: number = 0){
    if(this.host.audioEmitter){
      this.host.audioEmitter.setPosition(this.host.position.x, this.host.position.y, this.host.position.z + 1.0);
      this.host.footstepEmitter?.setPosition(this.host.position.x, this.host.position.y, this.host.position.z);
    }

    if(this.host.isDead()){
      this.host.damageList = [];
      this.host.getUpAnimationPlayed = false;
      if(this.host.deathStarted && !isDeathPose(this.host.animationState.index)){
        holdCorpsePose(this.host);
        this.host.deathAnimationPlayed = true;
      }
    }

    this.host.updateAnimationState();
    this.host.updateItems(delta);

    if(this.host.model instanceof GpuOdysseyModel && this.host.model.bonesInitialized){
      this.host.model.animateFrame = true;
      this.host.model.update(delta);
      this.host.updateWeaponModels(delta);
    }
  }

  getBodyBagRowId(): number {
    if(this.host.bodyBag > 0) return this.host.bodyBag;
    const fromAppearance = this.host.creatureAppearance?.body_bag;
    if(typeof fromAppearance === 'number' && fromAppearance > 0) return fromAppearance;
    return 0;
  }

  /**
   * Whether the appearance's bodybag.2da row is a corpse. Read from the
   * appearance row (not the creature's own BodyBag) when deciding whether the
   * body stays for good.
   */
  hasCorpseBodyBag(): boolean {
    const row = this.host.creatureAppearance?.body_bag;
    if(typeof row !== 'number' || row < 0) return false;
    return !!this.runtime.getSWRuleSet?.()?.bodyBags?.[row]?.corpse;
  }

  getBodyBagRule(): SWBodyBag | undefined {
    const rowId = this.host.getBodyBagRowId();
    return this.runtime.getSWRuleSet?.()?.bodyBags?.[rowId];
  }

  getBodyBagAppearance(): number {
    const bags = this.runtime.getSWRuleSet?.()?.bodyBags;
    const readAppearance = (rowId: number): number | undefined => {
      const row = bags?.[rowId];
      if(!row) return undefined;
      return row.appearance > 0 ? row.appearance : undefined;
    };

    const primary = readAppearance(this.host.getBodyBagRowId());
    if(primary != null) return primary;

    const altRow = this.host.creatureAppearance?.body_bag;
    if(typeof altRow === 'number' && altRow >= 0){
      const secondary = readAppearance(altRow);
      if(secondary != null) return secondary;
    }
    return 3;
  }

  getBodyBagPlaceable(): Placeable | undefined {
    if(!this.host.bodyBagObjectId) return undefined;
    const bag = this.runtime.getById(this.host.bodyBagObjectId) as unknown as Placeable;
    if(isPlaceable(bag)){
      return bag as Placeable;
    }
    return undefined;
  }

  getLootUseTarget(): Placeable | Creature {
    const bag = this.host.getBodyBagPlaceable();
    if(bag && !bag.destroyed){
      return bag;
    }
    return this.host;
  }

  hasLootableContents(): boolean {
    if(this.host.gold > 0) return true;
    for(let i = 0; i < this.host.inventory.length; i++){
      if(this.host.inventory[i]?.isDropable?.()) return true;
    }
    const slots = Object.keys(this.host.equipment) as (keyof typeof this.host.equipment)[];
    for(let i = 0; i < slots.length; i++){
      if(this.host.equipment[slots[i]]?.isDropable?.()) return true;
    }
    return false;
  }

  /**
   * A corpse is looted only through its body bag, which takes just the
   * droppable items and gold. A corpse without one has nothing to loot, even
   * when it still carries non-droppable gear (e.g. the Endar Spire Sith's
   * one-damage blaster).
   */
  canLootAsCorpse(_from?: GameObject): boolean {
    if(!this.host.isDead() && !this.host.isRetainedCorpse) return false;
    const bag = this.host.getBodyBagPlaceable();
    return !!bag && !bag.destroyed;
  }

  shouldSpawnBodyBag(): boolean {
    if(!this.host.isDestroyable) return false;
    if((this.runtime.getParty?.() ?? [])?.indexOf(this.host) >= 0) return false;
    // Use objectType check — isPlayer(this.host) type-narrows Creature to never in the false branch
    if(BitWise.InstanceOf(this.host.objectType, GameObjectType.PlayerCharacter)) return false;
    if(this.host.bodyBagObjectId) return false;

    const rule = this.host.getBodyBagRule();
    if(rule?.corpse) return true;

    if(this.host.gold > 0) return true;

    for(let i = 0; i < this.host.inventory.length; i++){
      if(this.host.inventory[i]?.isDropable?.()) return true;
    }

    const slots = Object.keys(this.host.equipment) as (keyof typeof this.host.equipment)[];
    for(let i = 0; i < slots.length; i++){
      const item = this.host.equipment[slots[i]];
      if(item?.isDropable?.()) return true;
    }

    return false;
  }

  spawnBodyBag(): number {
    if(!this.host.shouldSpawnBodyBag()) return GameObjectConstant.OBJECT_INVALID;

    const rule = this.host.getBodyBagRule();
    const bagId = Placeable.spawnBodyBagFrom(
      this.host,
      this.host.getBodyBagRowId(),
      rule,
      this.host.getBodyBagAppearance()
    );
    if(bagId !== GameObjectConstant.OBJECT_INVALID){
      this.host.bodyBagObjectId = bagId;
    }
    return bagId;
  }

  onServerDestroyEvent(){
    if(this.host.serverDestroyed || this.host.isRetainedCorpse) return;
    this.host.serverDestroyed = true;

    if(this.host.isDead() && this.host.isDestroyable && !this.host.bodyBagObjectId){
      this.emptyHands();
      this.host.spawnBodyBag();
    }

    const bag = this.host.getBodyBagPlaceable();

    // KeepCorpse leaves the body lying where it fell. A corpse-flagged bag
    // (krayt dragon, rancor) is an empty model that only holds the loot, so it
    // stays visible beside the body; an ordinary bag hides behind the body.
    if(this.host.keepCorpseOnDestroy){
      this.host.enterRetainedCorpse();
    }else if(bag){
      bag.setBodyBagVisible(true);
    }

    // A conversation goes away with its owner, even when the body stays.
    GameState.CutsceneManager?.onObjectDestroyed?.(this.host);

    // event 0xb removes the object from GetGameObject / tag lookup so
    // GetIsObjectValid / GetObjectByTag fail (k_ptar_ramp Calo082 gate). KeepCorpse
    // shells stay in area.creatures for visuals only.
    this.runtime.remove(this.host);
    // Fade path continues via willDestroy / updateDestroyFade → destroy
  }

  /** The body lets go of its weapons as its loot appears, those that can't be looted included. */
  private emptyHands(){
    if((this.runtime.getParty?.() ?? []).includes(this.host)) return;
    for(const item of [this.host.equipment?.RIGHTHAND, this.host.equipment?.LEFTHAND]){
      if(item?.model) this.host.model?.detachFromHook?.(item.model);
    }
  }

  enterRetainedCorpse(){
    if(this.host.isRetainedCorpse || this.host.destroyed) return;

    const area = this.host.area;
    this.host.disposeEndingVisuals();
    this.host.isRetainedCorpse = true;
    this.host.willDestroy = false;
    this.host.keepCorpseOnDestroy = false;
    this.host.retainedCorpseFadeRemaining = -1;
    this.host.retainedCorpseFadeTotal = 0;
    this.host.setOpacity(1);

    if(area){
      // Corpse-flagged bodies never join the three-body ring, so nothing
      // fades them out.
      if(this.hasCorpseBodyBag()){
        area.corpseCache.keep(this.host);
      }else{
        area.corpseCache.add(this.host);
      }
    }

    const bag = this.host.getBodyBagPlaceable();
    if(bag && !bag.isCorpse){
      bag.setBodyBagVisible(false);
    }

    // Hold the corpse pose
    if(!isCorpsePose(this.host.animationState.index)){
      holdCorpsePose(this.host);
      this.host.deathAnimationPlayed = true;
    }
  }

  /** Fade the body out over `fadeSec`, after it has lain there for `delaySec` more. */
  beginRetainedCorpseFadeOut(fadeSec: number = 1.0, delaySec: number = 0){
    if(!this.host.isRetainedCorpse || this.host.destroyed) return;
    const bag = this.host.getBodyBagPlaceable();
    if(bag) bag.setBodyBagVisible(true);
    this.host.retainedCorpseFadeTotal = Math.max(0, fadeSec);
    this.host.retainedCorpseFadeRemaining = this.host.retainedCorpseFadeTotal + Math.max(0, delaySec);
    if(this.host.retainedCorpseFadeRemaining <= 0){
      this.host.disposeRetainedCorpse(false);
    }
  }

  updateRetainedCorpse(delta: number = 0){
    if(this.host.destroyed || !this.host.isRetainedCorpse) return;

    if(this.host.audioEmitter){
      this.host.audioEmitter.setPosition(this.host.position.x, this.host.position.y, this.host.position.z + 1.0);
    }

    if(this.host.retainedCorpseFadeRemaining >= 0){
      this.host.retainedCorpseFadeRemaining -= delta;
      const total = this.host.retainedCorpseFadeTotal > 0 ? this.host.retainedCorpseFadeTotal : 1;
      const opacity = Math.min(1, Math.max(0, this.host.retainedCorpseFadeRemaining / total));
      this.host.setOpacity(opacity);
      Object.values(this.host.equipment).forEach(item => {
        if(item && item.model instanceof GpuOdysseyModel){
          item.model.setOpacity(opacity);
        }
      });
      if(this.host.retainedCorpseFadeRemaining <= 0){
        this.host.setOpacity(0);
        this.host.disposeRetainedCorpse(false);
        return;
      }
    }

    this.host.updateAnimationState();
    if(this.host.model instanceof GpuOdysseyModel && this.host.model.bonesInitialized){
      this.host.model.animateFrame = true;
      this.host.model.update(delta);
    }
  }

  clearCorpseDestroyState(){
    const wasScriptHidden = !!(this.host.isRetainedCorpse || this.host.serverDestroyed);
    const stillInObjectList = GameState.GameObjectManager.ObjectList.has(this.host.id);
    if(this.host.isRetainedCorpse){
      const area = this.host.area;
      area?.corpseCache?.remove(this.host);
      this.host.isRetainedCorpse = false;
    }
    this.host.corpseDestroyScheduled = false;
    this.host.serverDestroyed = false;
    this.host.keepCorpseOnDestroy = false;
    this.host.retainedCorpseFadeRemaining = -1;
    this.host.retainedCorpseFadeTotal = 0;
    this.host.setWillDestroy(false);
    this.host.setDelayUntilDestroy(0);
    this.host.setDelayUntilFade(0);
    this.host.setNoFadeOnDestroy(false);
    this.host.setOpacity(1);
    // Party TempDeath revive after KeepCorpse removed the object from script tables
    if(wasScriptHidden && !stillInObjectList){
      getDefaultRuntimeContext().register(this.host);
    }
  }

  disposeRetainedCorpse(revealBag: boolean = false){
    if(this.host.destroyed) return;
    const area = this.host.area;
    area?.corpseCache?.remove(this.host);

    if(revealBag){
      const bag = this.host.getBodyBagPlaceable();
      if(bag) bag.setBodyBagVisible(true);
    }

    this.host.isRetainedCorpse = false;
    this.host.willDestroy = false;
    this.host.serverDestroyed = true;
    GameObject.prototype.destroy.call(this.host);
    this.host.disposeCreatureVisuals();
  }

  updateDestroyFade(delta: number = 0): void {
    if(this.host.destroyed || this.host.isRetainedCorpse) return;

    // EventHandler destroy (0xb) — fires at DestroyObjectDelay
    if(!this.host.serverDestroyed && this.host.timeSinceDestroyStarted >= this.host.delayUntilFade){
      this.host.onServerDestroyEvent();
      // KeepCorpse converts to retained shell — stop the destroy timer path
      if(this.host.isRetainedCorpse) return;
    }

    GameObject.prototype.updateDestroyFade.call(this.host, delta);
    if(this.host.noFadeOnDestroy) return;
    if(this.host.timeSinceDestroyStarted >= this.host.delayUntilFade + this.host.fadeOutTime){
      const opacity = this.host.getDestroyFadeOpacity();
      Object.values(this.host.equipment).forEach(item => {
        if(item && item.model instanceof GpuOdysseyModel){
          item.model.setOpacity(opacity);
        }
      });
    }
  }

  destroy(): void {
    if(this.host.destroyed) return;

    // The area is unloading: tear the creature down now. Turning it into a kept
    // corpse (or dropping a body bag) would leave it in the area's creature list.
    if(this.host.area?.unloading){
      this.host.unlinkFromEncounter(false);
      this.disposeRetainedCorpse();
      return;
    }

    // KeepCorpse shell — only disposeRetainedCorpse / cache eviction tears it down
    if(this.host.isRetainedCorpse){
      return;
    }

    // EventHandler destroy (0xb)
    this.host.unlinkFromEncounter(false);

    if(!this.host.serverDestroyed){
      this.host.onServerDestroyEvent();
      if(this.host.isRetainedCorpse){
        // Converted to KeepCorpse shell — do not dispose visuals
        return;
      }
    }

    GameObject.prototype.destroy.call(this.host);
    this.host.disposeCreatureVisuals();
  }

  disposeCreatureVisuals(){
    if(this.host.head instanceof GpuOdysseyModel){
      if(isSceneNode(this.host.head.parent)){
        this.host.head.removeFromParent();
      }
      this.host.head.dispose();
      this.host.head = undefined;
    }

    // Empty each slot before destroying its item: a destroyed item leaves the
    // slot it is equipped in, and unequipping armor that way would reload the
    // body model of a creature that is going away.
    const equipment = this.host.equipment as Record<string, Item | undefined>;
    for(const slot of Object.keys(equipment)){
      const item = equipment[slot];
      if(!item) continue;
      equipment[slot] = undefined;
      item.destroy();
    }

    // Destroying an item takes it out of the inventory itself.
    const inventory = this.host.inventory.slice();
    this.host.inventory.length = 0;
    for(const item of inventory){
      item?.destroy();
    }

    GameState.FactionManager.RemoveCreatureFromFaction(this.host);

    if(this.host.debugLabel){
      this.host.debugLabel.dispose();
    }
  }

  unlinkFromEncounter(fromDestroySelf: boolean = false){
    if(this.host.encounterUnlinked) return;
    if(this.host.encounterObjectId === GameObjectConstant.OBJECT_INVALID) return;

    const encounter = this.runtime.getById(this.host.encounterObjectId);
    if(
      encounter &&
      isEncounter(encounter)
    ){
      (encounter as Encounter).removeFromActiveCreatureCount(
        this.host.challengeRating || 0,
        fromDestroySelf ? 1 : 0
      );
    }
    this.host.encounterUnlinked = true;
  }
}
