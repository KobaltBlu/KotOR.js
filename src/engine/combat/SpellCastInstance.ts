import { faceAlongFlight } from "@engine/combat/faceAlongFlight";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Creature } from "@engine/module/creature/Creature";
import type { TalentSpell } from "@engine/talents";
import { Group } from "@gpu/scene/Node";
import { Vector3 } from "@math";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { GameModels } from "@engine/render/gpu/GameModels";
import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine";
import { MDLLoader } from "@engine/loaders";
import { ActionType } from "@core/enums/actions/ActionType";
import { Utility } from "@core/utility/Utility";
import { getCounterSpellRange } from "@engine/combat/spellRange";
import {
  calculateLastSpellProjectileTimeMs,
  resolveSpellProjectilePathType,
  shouldDelaySpellImpactToLanding,
} from "@engine/combat/spellProjectileTime";
import { resolveSpellProjectileModelCandidates } from "@engine/combat/spellProjectileModel";
import {
  planGrenadeFlight,
  sampleGrenadeFlight,
  sampleSpellProjectilePosition,
  spellProjectileFacesFlight,
  type GrenadeWaypoint,
} from "@engine/combat/spellProjectileMotion";
import { areaGrenadeGroundProbe } from "@engine/combat/grenadeGroundProbe";
import { playSpellProjectileTravelAnimation, PROJECTILE_IMPACT_Z_OFFSET } from "@engine/combat/CombatProjectile";
import type { Item } from "@engine/module/Item";
import { EventBroadcastSafeProjectile } from "@engine/events/EventBroadcastSafeProjectile";
import { createSpellImpactEvent } from "@engine/events/EventSpellImpact";
import type { EventSpellImpact } from "@engine/events/EventSpellImpact";
import { ProjectilePath } from "@core/enums/combat/ProjectilePath";
import { AudioPriorityGroup } from "@core/enums/audio/AudioPriorityGroup";
import { SWGrenadeSound } from "@engine/rules/SWGrenadeSound";

import { isCreature } from "@engine/module/guards/isCreature";

const _projLookAhead = new Vector3();

/** Debug prefix — filter console on `[SpellCast]`. */
const LOG = (...args: unknown[]) => console.log('[SpellCast]', ...args);

/**
 * SpellCastInstance class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file SpellCastInstance.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
// The head fallback names the head hook node (`headhook`, or a node called
// `head`); it used to read a `head` model field that does not exist.
const PROJECTILE_HOOKS_HAND = ['handconjure', 'rhand'] as const;
const PROJECTILE_HOOKS_HEAD = ['headconjure', 'headhook', 'head', 'rhand'] as const;
const PROJECTILE_HOOKS_RHAND = ['rhand', 'handconjure'] as const;
const PROJECTILE_HOOKS_LHAND = ['lhand', 'rhand'] as const;

export class SpellCastInstance {

  context: GameState;
  spell: TalentSpell;
  owner: GameObject;
  target: GameObject;
  targetLocation: Vector3 = new Vector3(0, 0, 0);
  container: Group = new Group();

  conjtime: string;
  casttime: string;
  catchtime: string;
  conjanim: string;
  hostilesetting: number;
  iconresref: any;
  /** Caster model node the projectile is held on until it flies (names tried in order). */
  projectileHook: readonly string[] | undefined;
  projectileOrigin: Vector3 = new Vector3(0, 0, 0);
  projectileTarget: Vector3 = new Vector3(0, 0, 0);
  /** Flight path end points (v0 = hook/launch, v2 = target). */
  projectileCurve: { v0: Vector3; v1: Vector3; v2: Vector3 };

  projectile: GpuOdysseyModel;
  castTimeProgress: number = 0;
  projectileDistance: Vector3;
  casthandmodel: GpuOdysseyModel;
  castheadmodel: GpuOdysseyModel;
  castgrndmodel: GpuOdysseyModel;
  impactscript: string;
  casthandvisual: string;
  castheadvisual: string;
  castgrndvisual: string;
  castsound: string;
  flags: number;

  impacted: boolean = false;
  completed: boolean = false;
  interrupted: boolean = false;
  /** When false, skip counterspell scan (fake / item casts may opt out). */
  allowCounterSpell: boolean = true;
  /**
   * When true, run impact at end of projectile flight (grenade / throw),
   * matching SpellCastAndImpact delayed impact — not at cast-start.
   */
  impactAtProjectileLanding: boolean = false;
  /**
   * Keep the thrown mesh on the caster hand hook (no flight) until
   * {@link releaseFromHandHold} — used for grenade throw wind-up.
   */
  holdOnHand: boolean = false;
  /** Initial flight duration when impactAtProjectileLanding (for progress 1→0). */
  private flightDurationMs = 0;
  /** Planned touchdowns for a path 11 throw, set when flight starts. */
  private grenadeWaypoints: GrenadeWaypoint[] | undefined;
  /** Leg of the grenade flight reached so far (bounce sounds fire on entry). */
  private grenadeLeg = 0;
  /** Optional path override from ActionCastSpell param 9. */
  projectilePathOverride: number = -1;
  /** Item used for cast (grenade model fallback when projmodel empty). */
  castItem: Item | undefined;
  /** Snapshot of MDL resrefs at cast start — survives item destroy. */
  projectileModelCandidates: string[] = [];
  /** LoadCastVisual + castsound fired once at cast-phase start. */
  private castPhaseStarted = false;
  /** SetBehaviorListSpiral rand handedness (±1). */
  private spiralSign: number = 1;
  conjureTime = 3000;
  conjuring: boolean = false;
  /** Asked once when the conjuring is done; answering false ends the cast. */
  onConjured: (() => boolean) | undefined;
  castTime: number = 0;

  constructor(caster: GameObject, target: GameObject, spell: TalentSpell){
    this.context = caster.context;
    this.owner = caster;
    this.target = target;
    this.spell = spell;
  }

  /**
   * Apply conjure/cast timings and impact script from the talent.
   */
  applySpellData(options: { fake?: boolean } = {}){
    if(options.fake){
      this.impactscript = '';
      this.allowCounterSpell = false;
    }else{
      this.impactscript = this.spell?.impactscript || '';
      this.allowCounterSpell = true;
    }

    const conjMs = SpellCastInstance.parseTimeMs(this.spell?.getConjureTime?.() ?? this.spell?.conjtime, 3000);
    const castMs = SpellCastInstance.parseTimeMs(this.spell?.getCastTime?.() ?? this.spell?.casttime, 0);
    this.conjureTime = conjMs;
    this.castTime = castMs;
    this.casthandvisual = this.spell?.casthandvisual || '';
    this.castheadvisual = this.spell?.castheadvisual || '';
    this.castgrndvisual = this.spell?.castgrndvisual || '';
    this.castsound = this.spell?.castsound || '';
  }

  /**
   * End hand-hold wind-up and start projectile flight (grenade release).
   * Samples the current hand world position as the flight origin.
   */
  releaseFromHandHold(flightMs: number){
    this.holdOnHand = false;
    this.conjureTime = 0;
    if(this.projectile && this.getProjectileHookPosition(this.projectile.position)){
      this.projectileOrigin.copy(this.projectile.position);
      this.projectileCurve.v0.copy(this.projectileOrigin);
    }else if(this.projectile){
      this.projectileOrigin.copy(this.projectile.position);
      this.projectileCurve.v0.copy(this.projectileOrigin);
    }else{
      this.projectileOrigin.copy(this.owner.position);
      this.projectileCurve.v0.copy(this.projectileOrigin);
    }
    // Clear so the next update begins flight from the sampled origin.
    this.projectileDistance = undefined as any;
    if(flightMs > 0){
      this.castTime = Math.max(this.castTime || 0, flightMs);
      this.flightDurationMs = flightMs;
      this.impactAtProjectileLanding = true;
    }else{
      this.castTime = 0;
      this.flightDurationMs = 0;
      this.impactAtProjectileLanding = false;
    }
  }

  private static parseTimeMs(value: unknown, fallback: number): number {
    const n = typeof value === 'number' ? value : parseFloat(String(value ?? ''));
    if(isNaN(n) || n < 0){
      return fallback;
    }
    // spells.2da values are milliseconds; tiny values treated as seconds
    if(n > 0 && n < 20){
      return n * 1000;
    }
    return n;
  }

  private static pickGrenadeSoundRowField(
    row: Record<string, any> | undefined,
    ...keys: string[]
  ): string {
    if(!row) return '';
    const lowerMap: Record<string, any> = {};
    for(const key of Object.keys(row)){
      lowerMap[key.toLowerCase()] = row[key];
    }
    for(let i = 0; i < keys.length; i++){
      const value = lowerMap[keys[i].toLowerCase()];
      if(value != null && String(value).trim() !== '' && String(value) !== '****'){
        return String(value).trim();
      }
    }
    return '';
  }

  static getGrenadeSoundBySurfaceId(surfaceId: number): SWGrenadeSound | undefined {
    if(!Number.isFinite(surfaceId) || surfaceId < 0) return undefined;
    const fromRules = GameState.SWRuleSet?.grenadeSounds?.[surfaceId | 0];
    if(fromRules) return fromRules;

    const table = GameState.TwoDAManager?.datatables?.get('grenadesnd');
    if(!table) return undefined;
    const row =
      table.getByID?.(surfaceId) ||
      table.rows?.[surfaceId] ||
      table.rows?.[String(surfaceId)];
    return row ? SWGrenadeSound.From2DA(row) : undefined;
  }

  static getGrenadeSoundByLabel(label: string): SWGrenadeSound | undefined {
    const needle = String(label || '').trim().toLowerCase();
    if(!needle) return undefined;

    const list = GameState.SWRuleSet?.grenadeSounds;
    if(list?.length){
      for(let i = 0; i < list.length; i++){
        if((list[i]?.label || '').toLowerCase() === needle) return list[i];
      }
    }

    const table = GameState.TwoDAManager?.datatables?.get('grenadesnd');
    if(!table?.rows) return undefined;
    const keys = Object.keys(table.rows);
    for(let i = 0; i < keys.length; i++){
      const row = table.rows[keys[i]];
      if(SpellCastInstance.pickGrenadeSoundRowField(row, 'label').toLowerCase() === needle){
        return SWGrenadeSound.From2DA(row);
      }
    }
    return undefined;
  }

  static resolveSurfaceIdAtPosition(position: Vector3): number {
    const rooms = GameState.module?.area?.rooms;
    if(!rooms?.length || !position) return -1;
    for(let i = 0; i < rooms.length; i++){
      const faces = rooms[i]?.collisionManager?.walkmesh?.walkableFaces;
      if(!faces) continue;
      for(let j = 0; j < faces.length; j++){
        const face = faces[j];
        if(face?.triangle?.containsPoint?.(position)){
          return face.walkIndex | 0;
        }
      }
    }
    return -1;
  }

  static playGrenadeBounceSoundAt(
    surfaceId: number,
    position: Vector3,
    emitterOwner?: GameObject
  ): void {
    const resref = SpellCastInstance.getGrenadeSoundBySurfaceId(surfaceId)?.getSoundResRef();
    if(!resref) return;

    const emitter = emitterOwner?.audioEmitter;
    if(emitter && typeof emitter.playSound === 'function'){
      emitter.setPosition?.(position.x, position.y, position.z);
      emitter.playSound(resref);
      return;
    }

    const area = GameState.module?.area as any;
    if(area?.audioEmitter?.playSound){
      area.audioEmitter.setPosition?.(position.x, position.y, position.z);
      area.audioEmitter.playSound(resref);
    }
  }

  static playGrenadeBounceAtPosition(
    position: Vector3,
    emitterOwner?: GameObject
  ): void {
    const surfaceId = SpellCastInstance.resolveSurfaceIdAtPosition(position);
    if(surfaceId < 0) return;
    SpellCastInstance.playGrenadeBounceSoundAt(surfaceId, position, emitterOwner);
  }

  /**
   * Stamp spell-target fields so GetSpellTargetLocation / GetSpellTargetObject
   * work for item casts that never called useTalentOnObject.
   */
  stampSpellTarget(){
    if(this.spell){
      // Keep undefined / invalid for location casts — do not stamp the caster
      this.spell.oTarget = this.target;
    }
    const owner = this.owner as Creature;
    if(owner?.combatData){
      owner.combatData.lastSpellTarget = this.target;
    }
    // Object target (incl. self): keep location in sync for GetSpellTargetLocation
    if(this.target){
      this.targetLocation.copy(this.target.position);
      this.projectileTarget.copy(this.target.position);
      if(this.target !== this.owner && this.target.combatData){
        this.target.combatData.lastSpellAttacker = this.owner;
      }
    }
    this.owner.spellTargetPosition.copy(this.targetLocation);
  }

  /**
   * Notify the single-process BroadcastSafeProjectile path. Only skip the
   * event spawn when this instance already attached a projectile mesh.
   */
  private notifySafeProjectileBroadcast(alreadySpawned: boolean){
    const flightMs = Math.max(1, this.castTime | 0);
    const pathType = this.resolveProjectilePathType();
    const evt = new EventBroadcastSafeProjectile();
    evt.setCaller(this.owner);
    evt.setObject(this.owner);
    evt.spellId = this.spell?.id ?? -1;
    evt.targetId = this.target?.id ?? 0x7F000000;
    evt.flightMs = flightMs;
    evt.projectilePath = pathType;
    evt.itemId =
      this.castItem?.id ??
      (this.owner as Creature)?.spellCastItem?.id ??
      0;
    const hookPos = new Vector3();
    if(this.getProjectileHookPosition(hookPos)){
      evt.origin.copy(hookPos);
    }else{
      evt.origin.copy(this.owner.position);
    }
    evt.destination.copy(this.projectileTarget || this.targetLocation);
    evt.alreadySpawned = alreadySpawned;
    evt.execute();
  }

  private resolveProjectilePathType(): number {
    if(this.projectilePathOverride >= 0){
      return this.projectilePathOverride | 0;
    }
    const fromType = resolveSpellProjectilePathType(this.spell?.projtype);
    if(fromType !== ProjectilePath.DEFAULT){
      return fromType;
    }
    // Delayed throws / item casts default to grenade ground-ballistic path
    if(shouldDelaySpellImpactToLanding(this.spell, this.impactAtProjectileLanding)){
      return ProjectilePath.GRENADE;
    }
    return ProjectilePath.DEFAULT;
  }

  /**
   * Hook names for spells.2da projspwnpoint, most specific first. Only the
   * first one the caster model has is used; a spell without a spawn point
   * leaves from the caster's own position.
   */
  private resolveProjectileHook(): readonly string[] | undefined {
    const spawn = String(this.spell?.projspwnpoint ?? '').toLowerCase().trim();
    const model = this.owner?.model;
    if(!model) return undefined;
    const asNum = parseInt(spawn, 10);
    const kind = Number.isFinite(asNum) && String(asNum) === spawn
      ? asNum
      : spawn;
    let names: readonly string[];
    if(kind === 1 || kind === 'hand' || kind === 'handconjure'){
      names = PROJECTILE_HOOKS_HAND;
    }else if(kind === 2 || kind === 'head' || kind === 'headconjure'){
      names = PROJECTILE_HOOKS_HEAD;
    }else if(kind === 3 || kind === 'throw' || kind === 'rhand' || kind === 'right'){
      names = PROJECTILE_HOOKS_RHAND;
    }else if(kind === 'lhand' || kind === 'left'){
      names = PROJECTILE_HOOKS_LHAND;
    }else{
      return undefined;
    }
    return model.hasNode(names) ? names : undefined;
  }

  /** World position of the projectile hook; false when there is no hook or model. */
  private getProjectileHookPosition(out: Vector3): boolean {
    return !!this.projectileHook && !!this.owner?.model?.getNodeWorldPosition(this.projectileHook, out);
  }

  init(){
    this.projectileHook = undefined;
    this.projectileOrigin = new Vector3();
    this.projectileTarget = new Vector3();
    this.projectileCurve = {
      v0: new Vector3( 0, 0, 0 ),
      v1: new Vector3( 0, 0, 0 ),
      v2: new Vector3( 0, 0, 0 ),
    };

    if(this.target){
      this.projectileTarget.copy(this.target.position);
      this.projectileTarget.x += Math.random() * (0.25 - -0.25) + -0.25;
      this.projectileTarget.y += Math.random() * (0.25 - -0.25) + -0.25;
      this.projectileCurve.v2.copy(this.projectileTarget);
    }else if(this.targetLocation){
      this.projectileTarget.copy(this.targetLocation);
      this.projectileCurve.v2.copy(this.projectileTarget);
    }

    this.stampSpellTarget();

    // CalculateLastSpellProjectileTime for delayed-impact throws / L / W.
    // Hand-hold wind-up defers flight timing until releaseFromHandHold.
    // proj==0 only means no projectile delay — keep spells.2da casttime for VFX.
    if(this.holdOnHand){
      this.impactAtProjectileLanding = false;
      this.castTime = 0;
      this.conjureTime = 0;
    }else if(shouldDelaySpellImpactToLanding(this.spell, this.impactAtProjectileLanding)){
      this.impactAtProjectileLanding = true;
      const origin = this.owner.position;
      const dest = this.projectileTarget || this.targetLocation;
      const distance = origin.distanceTo(dest);
      // Speed follows the override; the +2500 hang follows the spell's own path.
      const spellPath = resolveSpellProjectilePathType(this.spell?.projtype);
      const pathType = this.projectilePathOverride > 0 ? this.projectilePathOverride : spellPath;
      const flightMs = calculateLastSpellProjectileTimeMs(distance, pathType, {
        spellPath,
        round: GameState.GameKey === GameEngineType.TSL,
      });
      this.castTime = Math.max(this.castTime || 0, flightMs);
    }else if(typeof this.spell?.proj === 'number' && (this.spell.proj | 0) === 0){
      this.impactAtProjectileLanding = false;
    }

    const castItem =
      this.castItem ||
      (this.owner as Creature)?.spellCastItem as Item | undefined;
    if(castItem && isCreature(this.owner)){
      (this.owner as Creature).spellCastItem = castItem;
    }

    // Snapshot resrefs before DecrementUses may destroy the item object
    this.projectileModelCandidates = resolveSpellProjectileModelCandidates(
      this.spell,
      castItem
    );

    LOG('init', {
      spellId: this.spell?.id,
      impactscript: this.impactscript,
      proj: this.spell?.proj,
      projmodel: this.spell?.projmodel,
      projtype: this.spell?.projtype,
      candidates: this.projectileModelCandidates.slice(),
      castTime: this.castTime,
      impactAtLanding: this.impactAtProjectileLanding,
      conjureTime: this.conjureTime,
      targetId: this.target?.id,
      targetLoc: {
        x: this.projectileTarget?.x,
        y: this.projectileTarget?.y,
        z: this.projectileTarget?.z,
      },
      spellTargetPos: {
        x: this.owner.spellTargetPosition?.x,
        y: this.owner.spellTargetPosition?.y,
        z: this.owner.spellTargetPosition?.z,
      },
      hasEffectsGroup: !!this.owner.context?.group?.effects,
      castItemId: castItem?.id,
    });

    // Single-process: SpellCastInstance.castTime IS the AddEventDeltaTime
    // delay — run impactscript in impact at landing. Do not also queue
    // EventSpellImpact here (that path skipped impact and often never fired).
    this.spiralSign = Math.random() < 0.5 ? -1 : 1;
    void this.spawnProjectileModel();
  }

  /**
   * Load spells.2da projmodel, falling back to the thrown item MDL (grenades).
   * projectile loads projmodel; empty grenade rows use the item mesh.
   */
  private async spawnProjectileModel(){
    const candidates =
      this.projectileModelCandidates.length > 0
        ? this.projectileModelCandidates
        : resolveSpellProjectileModelCandidates(this.spell, this.castItem);

    LOG('spawnProjectileModel start', { candidates: candidates.slice() });

    for(const resRef of candidates){
      if(this.completed || this.interrupted){
        LOG('spawn aborted (completed/interrupted)', {
          completed: this.completed,
          interrupted: this.interrupted,
          resRef,
        });
        return;
      }
      try{
        const mdl = await MDLLoader.loader.load(resRef);
        if(!mdl || this.completed || this.interrupted){
          LOG('spawn mdl miss or aborted', {
            resRef,
            hasMdl: !!mdl,
            completed: this.completed,
            interrupted: this.interrupted,
          });
          continue;
        }
        const model = await GameModels.create(mdl, {
          context: this.owner.context,
          lighting: true,
        });
        if(!model || this.completed || this.interrupted){
          LOG('spawn FromMDL miss or aborted', {
            resRef,
            hasModel: !!model,
            completed: this.completed,
            interrupted: this.interrupted,
          });
          model?.dispose?.();
          continue;
        }
        const group = this.owner.context?.group?.effects;
        if(!group){
          LOG('spawn FAIL no effects group', { resRef });
          model.dispose();
          continue;
        }
        this.projectile = model;
        // This cast flies and animates it.
        model.animatedByOwner = true;
        group.add(model);
        this.attachProjectileToHook(model);
        playSpellProjectileTravelAnimation(model);
        this.playProjectileLaunchSound();
        LOG('spawn OK', {
          resRef,
          origin: {
            x: this.projectileOrigin?.x,
            y: this.projectileOrigin?.y,
            z: this.projectileOrigin?.z,
          },
          hook: !!this.projectileHook,
        });
        // Mesh attached — skip BroadcastSafeProjectile duplicate
        this.notifySafeProjectileBroadcast(true);
        return;
      }catch(e){
        LOG('spawn candidate error', { resRef, error: String(e) });
      }
    }

    if(!this.completed && !this.interrupted){
      LOG('spawn FALLBACK BroadcastSafeProjectile', {
        candidatesTried: candidates.slice(),
      });
      this.notifySafeProjectileBroadcast(false);
    }
  }

  private attachProjectileToHook(model: GpuOdysseyModel){
    const hook = this.owner.model ? this.resolveProjectileHook() : undefined;
    if(hook){
      this.projectileHook = hook;
      this.getProjectileHookPosition(model.position);
      this.projectileOrigin.copy(model.position);
      this.projectileCurve.v0.copy(this.projectileOrigin);
    }else{
      this.projectileOrigin.copy(this.owner.position);
      this.projectileCurve.v0.copy(this.projectileOrigin);
      model.position.copy(this.projectileOrigin);
    }
  }

  /** HandleServerToPlayerSafeProjectileSpell Play3DOneShotSound(projsound). */
  private playProjectileLaunchSound(){
    const resRef = String(this.spell?.projsound ?? '').trim().toLowerCase();
    if(!resRef || resRef === '****') return;
    const emitter = (this.owner as Creature).audioEmitter;
    if(!emitter?.playSoundFireAndForget) return;
    const pos = this.projectileOrigin || this.owner.position;
    emitter.setPosition?.(pos.x, pos.y, pos.z);
    emitter.setPriorityGroupId?.(AudioPriorityGroup.NORMAL_SPELL_EFFECTS);
    emitter.playSoundFireAndForget(resRef);
  }

  private static isEmptyVisualResRef(value: unknown): boolean {
    const s = String(value ?? '').trim();
    return !s || s === '****';
  }

  /**
   * LoadCastVisual + castsound — once at cast-phase start.
   * Head → headconjure, hand → handconjure, ground → root; loop cast01.
   */
  private beginCastPhase(){
    if(this.castPhaseStarted || this.completed || this.interrupted) return;
    this.castPhaseStarted = true;
    this.playCastSound();
    void this.loadCastVisuals();
    LOG('beginCastPhase', {
      spellId: this.spell?.id,
      castsound: this.castsound,
      castheadvisual: this.castheadvisual,
      casthandvisual: this.casthandvisual,
      castgrndvisual: this.castgrndvisual,
      castTime: this.castTime,
    });
  }

  private playCastSound(){
    const resRef = String(this.castsound ?? '').trim().toLowerCase();
    if(SpellCastInstance.isEmptyVisualResRef(resRef)) return;
    const emitter = (this.owner as Creature).audioEmitter;
    if(!emitter?.playSoundFireAndForget) return;
    const pos = this.owner.position;
    emitter.setPosition?.(pos.x, pos.y, pos.z);
    emitter.setPriorityGroupId?.(AudioPriorityGroup.NORMAL_SPELL_EFFECTS);
    emitter.playSoundFireAndForget(resRef);
  }

  private async loadCastVisuals(){
    const model = this.owner?.model;
    if(!model) return;

    const specs: {
      resRef: string;
      hook: string;
      assign: (m: GpuOdysseyModel) => void;
    }[] = [];

    if(!SpellCastInstance.isEmptyVisualResRef(this.castheadvisual)){
      specs.push({
        resRef: String(this.castheadvisual).trim().toLowerCase(),
        hook: ['headconjure', 'head', 'headhook'].find((name) => model.hasNode(name)) ?? '',
        assign: (m) => { this.castheadmodel = m; },
      });
    }
    if(!SpellCastInstance.isEmptyVisualResRef(this.casthandvisual)){
      specs.push({
        resRef: String(this.casthandvisual).trim().toLowerCase(),
        hook: ['handconjure', 'rhand', 'lhand'].find((name) => model.hasNode(name)) ?? '',
        assign: (m) => { this.casthandmodel = m; },
      });
    }
    if(!SpellCastInstance.isEmptyVisualResRef(this.castgrndvisual)){
      specs.push({
        resRef: String(this.castgrndvisual).trim().toLowerCase(),
        hook: model.getRootOdysseyNode()?.name ?? '',
        assign: (m) => { this.castgrndmodel = m; },
      });
    }

    for(const spec of specs){
      if(this.completed || this.interrupted) return;
      try{
        const mdl = await MDLLoader.loader.load(spec.resRef);
        if(!mdl || this.completed || this.interrupted) continue;
        const visual = await GameModels.create(mdl, {
          context: this.owner.context,
        });
        if(!visual || this.completed || this.interrupted){
          visual?.dispose?.();
          continue;
        }
        // Rides on the caster's node; this cast animates it.
        model.mount(spec.hook, visual);
        // PlayAnimation("cast01", loop=1)
        visual.playAnimation('cast01', true);
        spec.assign(visual);
      }catch(e){
        LOG('cast visual load error', { resRef: spec.resRef, error: String(e) });
      }
    }
  }

  /**
   * Each time the grenade touches down and starts its next hop, play the
   * grenadesnd row for the surface it is hopping onto. Nothing plays at the
   * throw or at the final landing.
   */
  private playGrenadeTouchdowns(leg: number){
    const waypoints = this.grenadeWaypoints;
    if(!waypoints) return;
    const last = Math.min(leg, waypoints.length - 1);
    while(this.grenadeLeg < last){
      this.grenadeLeg++;
      const next = waypoints[this.grenadeLeg];
      if(next.surfaceId >= 0){
        SpellCastInstance.playGrenadeBounceSoundAt(
          next.surfaceId,
          waypoints[this.grenadeLeg - 1].position,
          this.owner
        );
      }
    }
  }

  /** TSL's rockets, darts and launched grenades fly at the body of their target, wherever it goes. */
  private aimAtMovingTarget(){
    if(GameState.GameKey !== GameEngineType.TSL || (this.spell?.itemtargeting | 0) !== 3) return;
    if(!this.target || this.target.destroyed) return;
    this.projectileTarget.copy(this.target.position);
    this.projectileTarget.z += PROJECTILE_IMPACT_Z_OFFSET;
  }

  private syncProjectileOrientation(from: Vector3, to: Vector3){
    if(!this.projectile) return;
    faceAlongFlight(this.projectile, from, to);
  }

  /** For a saved game: the impact still to come once the power has left the caster. */
  createImpactEvent(): EventSpellImpact | undefined {
    if(this.impacted || this.completed || this.interrupted || this.holdOnHand || this.conjureTime > 0) return undefined;
    return createSpellImpactEvent({
      caster: this.owner,
      spell: this.spell,
      target: this.target,
      itemId: (this.castItem ?? (this.owner as Creature).spellCastItem)?.id,
      impactPosition: this.targetLocation,
      delayMs: this.castTime,
    });
  }

  private fizzles(): boolean {
    const ask = this.onConjured;
    this.onConjured = undefined;
    return !!ask && !ask();
  }

  /**
   * Cancel cast before impact. Skips impact script and cleans VFX.
   */
  interrupt(){
    if(this.completed || this.interrupted){
      return;
    }
    LOG('interrupt', {
      spellId: this.spell?.id,
      impacted: this.impacted,
      castTime: this.castTime,
      hasProjectile: !!this.projectile,
    });
    this.interrupted = true;
    this.conjuring = false;
    this.conjureTime = 0;
    this.castTime = 0;
    this.completed = true;
    this.clearOwnerSpellRound({ unpause: true });
    this.dispose();
  }

  private clearOwnerSpellRound(options: { unpause?: boolean } = {}){
    const round = (this.owner as any)?.combatRound;
    if(isCreature(this.owner)){
      (this.owner as Creature).itemSpellCastActive = false;
    }
    if(!round){
      return;
    }
    if(typeof round.removeSpellActionFromRound === 'function'){
      round.removeSpellActionFromRound();
    }else{
      round.spellCastRound = false;
    }
    // Interrupt aborts the cast pause; normal complete leaves pauseTimer for catch-time
    if(options.unpause && typeof round.unpauseRound === 'function'){
      round.unpauseRound(this.owner);
    }
  }

  /**
   * True if a living counterspeller is holding stance on this caster.
   */
  findCounterSpeller(): Creature | undefined {
    if(!this.allowCounterSpell || !this.owner?.area){
      return undefined;
    }
    const creatures = this.owner.area.creatures || [];
    const party = GameState.PartyManager?.party || [];
    const candidates = [...creatures];
    for(let i = 0; i < party.length; i++){
      if(candidates.indexOf(party[i]) < 0){
        candidates.push(party[i]);
      }
    }

    for(let i = 0; i < candidates.length; i++){
      const creature = candidates[i] as Creature;
      if(!isCreature(creature)){
        continue;
      }
      if(creature === this.owner || creature.isDead?.() || creature.isDebilitated?.()){
        continue;
      }
      if(creature.area !== this.owner.area){
        continue;
      }
      const action = creature.action || creature.actionQueue?.[0];
      if(!action || action.type !== ActionType.ActionCounterSpell){
        continue;
      }
      const focus = action.getParameter?.(0);
      const focusId = typeof focus === 'number' ? focus : (focus as GameObject)?.id;
      if(focus !== this.owner && focusId !== this.owner.id){
        continue;
      }
      if(Utility.Distance2D(creature.position, this.owner.position) > getCounterSpellRange()){
        continue;
      }
      return creature;
    }
    return undefined;
  }

  update(delta: number = 0){
    if(this.completed || this.interrupted){
      return;
    }

    // Grenade throw wind-up: mesh stays on handconjure/rhand until release.
    if(this.holdOnHand){
      if(this.projectile && this.getProjectileHookPosition(this.projectile.position)){
        this.projectileOrigin.copy(this.projectile.position);
        this.projectileCurve.v0.copy(this.projectileOrigin);
      }
      if(this.projectile){
        this.projectile.update(delta);
      }
      if(this.casthandmodel){
        this.casthandmodel.update(delta);
      }
      if(this.castheadmodel){
        this.castheadmodel.update(delta);
      }
      if(this.castgrndmodel){
        this.castgrndmodel.update(delta);
      }
      return;
    }

    const delayImpactToLanding = shouldDelaySpellImpactToLanding(
      this.spell,
      this.impactAtProjectileLanding
    );
    if(this.conjureTime > 0){
      this.conjuring = true;

      if(this.findCounterSpeller()){
        this.interrupt();
        return;
      }

      this.conjureTime -= (1000 * delta);

      if(this.projectile && this.getProjectileHookPosition(this.projectile.position)){
        this.projectileOrigin.copy(this.projectile.position);
        this.projectileCurve.v0.copy(this.projectileOrigin);
      }
    }else if(this.fizzles()){
      this.interrupt();
      return;
    }else if(this.castTime > 0){
      this.conjuring = false;
      this.beginCastPhase();

      // Item casts skip conjure — keep mesh on handconjure until flight starts
      if(this.projectile && !this.projectileDistance && this.getProjectileHookPosition(this.projectile.position)){
        this.projectileOrigin.copy(this.projectile.position);
        this.projectileCurve.v0.copy(this.projectileOrigin);
      }

      const durationForProgress = Math.max(
        1,
        this.impactAtProjectileLanding
          ? this.castTime
          : SpellCastInstance.parseTimeMs(
              (this.spell.getCastTime?.() as any) || this.castTime || 1,
              this.castTime
            ) * 0.5
      );
      // Progress 1→0 as remaining castTime drains (curve uses 1 - progress)
      if(!this.impactAtProjectileLanding){
        this.castTimeProgress = this.castTime / durationForProgress;
        if(this.castTimeProgress > 1){
          this.castTimeProgress = 1;
        }
      }else{
        if(this.flightDurationMs <= 0){
          this.flightDurationMs = this.castTime;
        }
        const flight = Math.max(1, this.flightDurationMs);
        this.castTimeProgress = Math.min(1, Math.max(0, this.castTime / flight));
      }

      if(this.projectile) this.aimAtMovingTarget();

      if(this.projectile && !this.projectileDistance){
        this.projectileDistance = this.projectileTarget.clone().sub(this.projectileOrigin);
        this.grenadeWaypoints = undefined;
        this.grenadeLeg = 0;
        if(this.resolveProjectilePathType() === ProjectilePath.GRENADE){
          this.grenadeWaypoints = planGrenadeFlight(
            this.projectileOrigin,
            this.projectileTarget,
            this.flightDurationMs || this.castTime,
            areaGrenadeGroundProbe(GameState.module?.area)
          );
        }
      }

      // Instant non-projectile spells impact once at cast-start; throws / L on land
      if(!delayImpactToLanding && !this.impacted){
        this.impact();
      }

      if(this.projectile && this.projectileDistance){
        const t = 1 - this.castTimeProgress;
        const pathType = this.resolveProjectilePathType();
        const flightMs = this.flightDurationMs || this.castTime;
        if(pathType === ProjectilePath.GRENADE && this.grenadeWaypoints){
          const leg = sampleGrenadeFlight(
            this.projectileOrigin,
            this.grenadeWaypoints,
            t * flightMs,
            this.projectile.position
          );
          this.playGrenadeTouchdowns(leg);
        }else{
          sampleSpellProjectilePosition(
            pathType,
            this.projectileOrigin,
            this.projectileTarget,
            t,
            this.projectile.position,
            { totalMs: flightMs, spiralSign: this.spiralSign }
          );
        }
        if(spellProjectileFacesFlight(this.spell?.projorientation)){
          sampleSpellProjectilePosition(
            pathType,
            this.projectileOrigin,
            this.projectileTarget,
            Math.min(1, t + 0.05),
            _projLookAhead,
            { totalMs: flightMs, spiralSign: this.spiralSign, grenadeWaypoints: this.grenadeWaypoints }
          );
          this.syncProjectileOrientation(this.projectile.position, _projLookAhead);
        }
      }

      this.castTime -= (1000 * delta);
    }else{
      this.conjuring = false;

      // Instant spells with casttime 0 still get castsound / cast visuals once
      this.beginCastPhase();

      // Delayed throws impact on landing; instant / proj==0 impact when conjure ends
      if(delayImpactToLanding || !this.impacted){
        this.impact();
      }

      this.completed = true;
      this.clearOwnerSpellRound({ unpause: false });
    }

    if(this.castheadmodel){
      this.castheadmodel.update(delta);
    }
    if(this.casthandmodel){
      this.casthandmodel.update(delta);
    }
    if(this.castgrndmodel){
      this.castgrndmodel.update(delta);
    }

    if(this.projectile){
      this.projectile.update(delta);
    }
  }

  impact(){
    if(this.impacted || this.interrupted){
      return;
    }
    this.impacted = true;
    // InstantUseItem / zero-casttime paths may call impact without update
    this.beginCastPhase();

    this.stampSpellTarget();

    const impactPos = this.projectileTarget || this.targetLocation;
    LOG('impact', {
      spellId: this.spell?.id,
      impactscript: this.impactscript,
      impactPos: impactPos
        ? { x: impactPos.x, y: impactPos.y, z: impactPos.z }
        : undefined,
      spellTargetPos: {
        x: this.owner.spellTargetPosition?.x,
        y: this.owner.spellTargetPosition?.y,
        z: this.owner.spellTargetPosition?.z,
      },
      talentTargetId: this.spell?.oTarget?.id,
    });

    // EventSpellImpact (0x08) runs the impactscript after flight.
    // SpellCastInstance.castTime is that delay in-process — run it here.
    if(isCreature(this.owner)){
      const cd = (this.owner as Creature).combatData;
      if(cd){
        cd.lastForcePowerSuccess = true;
      }
    }
    const script = String(this.impactscript || '').trim();
    if(script && script !== '****'){
      const instance = GameState.NWScript.Load(script);
      if(instance) {
        LOG('impactscript run', { script });
        instance.talent = this.spell;
        instance.run(this.owner, 0);
      }else{
        LOG('impactscript LOAD FAILED', { script });
      }
    }else{
      LOG('impactscript empty — no AoE/VFX from NSS', {
        raw: this.impactscript,
      });
    }

    // Cast visuals are owned by beginCastPhase / LoadCastVisual for the full
    // casttime window — do not re-spawn a one-shot hand glow here.

    if(this.projectile){
      this.projectile.dispose();
      this.projectile = undefined as any;
    }

  }

  dispose(){
    try{
      if(this.castheadmodel) this.castheadmodel.dispose();
    }catch(_e){ /* already disposed */ }
    try{
      if(this.casthandmodel) this.casthandmodel.dispose();
    }catch(_e){ /* already disposed */ }
    try{
      if(this.castgrndmodel) this.castgrndmodel.dispose();
    }catch(_e){ /* already disposed */ }
    try{
      if(this.projectile) this.projectile.dispose();
    }catch(_e){ /* already disposed */ }
    this.castheadmodel = undefined as any;
    this.casthandmodel = undefined as any;
    this.castgrndmodel = undefined as any;
    this.projectile = undefined as any;
    if(this.container) this.container.removeFromParent();
  }

}
