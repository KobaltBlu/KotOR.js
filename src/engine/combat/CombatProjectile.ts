import { Vector3 } from "@math";
import { faceAlongFlight } from "@engine/combat/faceAlongFlight";
import type { IModelHandle } from "@engine/interface/odyssey/IModelHandle";
import { GameState } from "@engine/runtime/GameState";
import { MDLLoader } from "@engine/loaders";
import type { Creature } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { OdysseyModel } from "@engine/odyssey";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { GameModels } from "@engine/render/gpu/GameModels";
import { sharedVisuals } from "@engine/multiplayer/multiplayerRole";
import type { CombatAttackData } from "@engine/combat/CombatAttackData";
import { AudioPriorityGroup } from "@core/enums/audio/AudioPriorityGroup";
import { AttackResult } from "@core/enums/combat/AttackResult";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { isDoor } from "@engine/module/guards/isDoor";
import { isPlaceable } from "@engine/module/guards/isPlaceable";
import { spawnGroundMark, spawnWorldImpactVfx } from "@engine/combat/rangedImpactVfx";

/**
 * Client-side traveling blaster bolt —
 * projectile via HandleServerToPlayerSafeProjectileProjectile.
 *
 * Model / ShotSound / MuzzleFlash from ammunitiontypes.2da.
 * Flight anim: travel01 (projectile SetAnimation case 1).
 *
 * @file CombatProjectile.ts
 */

export type AmmunitionTypeRow = {
  model?: string;
  model0?: string;
  model1?: string;
  shotsound0?: string;
  shotsound1?: string;
  impactsound0?: string;
  impactsound1?: string;
  muzzleflash?: string;
  shieldhit?: string | number;
};

/** ResolveRangedHit fallback when impact node missing. */
export const PROJECTILE_IMPACT_Z_OFFSET = 1.25;

/** Flash where a bolt meets an energy shield. */
export const VFX_COM_SHIELD_REFLECT = 0xfab; // 4011

/** A defender swings at a bolt this long before it arrives. */
const DEFLECT_SWING_LEAD_MS = 110;

/** Results whose bolt reaches its target's body. */
const HIT_RESULTS: ReadonlySet<AttackResult> = new Set([
  AttackResult.HIT_SUCCESSFUL, AttackResult.CRITICAL_HIT, AttackResult.AUTOMATIC_HIT, AttackResult.ATTACK_RESISTED,
]);

const _tmpOrigin = new Vector3();
const _tmpTarget = new Vector3();
const _tmpPosition = new Vector3();

function pickResRef(...candidates: (string | undefined | null)[]): string {
  for(let i = 0; i < candidates.length; i++){
    const v = candidates[i];
    if(v && v !== '****' && String(v).trim()){
      return String(v).trim().toLowerCase();
    }
  }
  return '';
}

/** 2DA column names vary in case (Model0 vs model0). */
function pickRowResRef(row: Record<string, any> | undefined, ...keys: string[]): string {
  if(!row) return '';
  const lowerMap: Record<string, any> = {};
  for(const k of Object.keys(row)){
    lowerMap[k.toLowerCase()] = row[k];
  }
  return pickResRef(...keys.map((k) => lowerMap[k.toLowerCase()]));
}

function tryModelNodeWorldPos(
  model: IModelHandle | undefined,
  names: readonly string[],
  out: Vector3
): boolean {
  return !!model?.getNodeWorldPosition?.(names, out);
}

/**
 * ammunitiontypes.2da row for a ranged weapon (baseitems.ammunitiontype).
 */
export function getAmmunitionTypeRow(weapon: Item | undefined): AmmunitionTypeRow | undefined {
  if(!weapon?.baseItem) return undefined;
  const ammoId = weapon.baseItem.ammunitionType;
  if(ammoId == null || ammoId < 0) return undefined;
  const table = GameState.TwoDAManager?.datatables?.get('ammunitiontypes');
  if(!table) return undefined;
  return (
    table.getByID?.(ammoId) ||
    table.rows?.[ammoId] ||
    table.rows?.[String(ammoId)] ||
    undefined
  );
}

/** Doors and placeables have an impact point named after their own model. */
function getImpactNodeName(target: GameObject): string {
  if(isPlaceable(target)) return `${target.model?.name ?? ''}_impact`;
  if(isDoor(target)) return `${target.model?.name ?? ''}impc`;
  return 'impact';
}

/**
 * hit aim: the target's impact node, else position.z + 1.25.
 */
export function getProjectileImpactPosition(
  target: GameObject | undefined,
  out: Vector3 = new Vector3()
): Vector3 {
  if(!target){
    out.set(0, 0, 0);
    return out;
  }

  const model = (target as Creature).model;
  if(tryModelNodeWorldPos(model, [getImpactNodeName(target)], out)){
    return out;
  }

  out.copy(target.position);
  out.z += PROJECTILE_IMPACT_Z_OFFSET;
  return out;
}

/**
 * Where a turned-back bolt meets its defender: model node "impact_bolt", else position.z + 1.25.
 */
export function getProjectileDeflectPosition(target: GameObject, out: Vector3 = new Vector3()): Vector3 {
  if(tryModelNodeWorldPos((target as Creature).model, ['impact_bolt'], out)){
    return out;
  }
  out.copy(target.position);
  out.z += PROJECTILE_IMPACT_Z_OFFSET;
  return out;
}

/** forceshields.2da row of the shield a creature is wearing; 0 for none. */
export function getActiveForceShield(creature: Creature | undefined): number {
  return creature?.getEffect?.(GameEffectType.EffectForceShield)?.getInt(0) || 0;
}

/** Whether the weapon's ammunition is turned aside by energy shields. */
export function isShieldStoppedAmmunition(weapon: Item | undefined): boolean {
  const row = getAmmunitionTypeRow(weapon) as Record<string, any> | undefined;
  if(!row) return false;
  for(const key of Object.keys(row)){
    if(key.toLowerCase() === 'shieldhit') return (parseInt(String(row[key]), 10) || 0) !== 0;
  }
  return false;
}

/** The part of a bolt's flight after it has been parried, returned or reflected. */
export type ProjectileSecondLeg = {
  target: Vector3;
  durationMs: number;
  /** A returned bolt keeps aiming at the creature that fired it. */
  follow?: GameObject;
  /** The bolt turns this far from the defender instead of at the body. */
  shieldRadius: number;
  /** Flash where the bolt turns. */
  turnVfx?: number;
};

type MuzzleHook = { model: GpuOdysseyModel, node: string };

/** Where a shot leaves from, written to `out`, and the node there if there is one. */
function findMuzzleHook(
  creature: Creature,
  offHand: boolean,
  out: Vector3
): MuzzleHook | undefined {
  const weapon = offHand ? creature.equipment?.LEFTHAND : creature.equipment?.RIGHTHAND;
  const places: [IModelHandle | undefined, string[]][] = [
    [creature.model, [offHand ? 'lbullet' : 'rbullet', 'bullethook', 'bullethook0', 'gunhook0']],
    [weapon?.model, ['bullethook', 'bullethook0', 'gunhook0', 'rbullet', 'lbullet']],
    [creature.model, [offHand ? 'lhand' : 'rhand']],
  ];
  for(const [model, nodes] of places){
    for(const node of nodes){
      if(tryModelNodeWorldPos(model, [node], out)) return { model: model as GpuOdysseyModel, node };
    }
  }

  out.copy(creature.position);
  out.z += 1.2;
  return undefined;
}

/** The flash rides on the node the shot left from, turned the way the gun points. */
function showMuzzleFlash(flash: GpuOdysseyModel, hook: MuzzleHook | undefined, origin: Vector3){
  if(!hook?.model.attachToHook?.(hook.node, flash)){
    flash.position.copy(origin);
    GameState.group.effects.add(flash);
  }
  playMuzzleFlashAnimation(flash);
  setTimeout(() => {
    try{
      if(flash.mountedOn) flash.mountedOn.detachFromHook(flash);
      else flash.removeFromParent();
      flash.dispose();
    }catch(_e){ /* ignore */ }
  }, 400);
}

function playShotSound(resRef: string, position: Vector3, creature: Creature){
  if(!resRef) return;
  const emitter = creature.audioEmitter;
  if(!emitter) return;
  emitter.setPosition(position.x, position.y, position.z);
  emitter.setPriorityGroupId?.(AudioPriorityGroup.COMBAT);
  emitter.playSoundFireAndForget(resRef);
}

/** projectile SetAnimation case 1 → travel01. */
export function playSpellProjectileTravelAnimation(model: GpuOdysseyModel){
  if(model.playAnimation('travel01', true)){
    // Apply t=0 controllers immediately (travel01 length is often 0) so birthRate is live
    // before the first emitter tick.
    model.animationManager?.update?.(0);
    return;
  }
  if(model.playAnimation(1, true)){
    model.animationManager?.update?.(0);
    return;
  }
  try{ model.playAnimation('default', true); }catch(_e){ /* ignore */ }
}

/** projectile SetAnimation case 2 → impact01 (non-looping). */
function playImpactAnimation(model: GpuOdysseyModel){
  if(model.playAnimationOrDefault('impact01', false)){
    model.animationManager?.update?.(0);
    return;
  }
  if(model.playAnimation(2, false)){
    model.animationManager?.update?.(0);
    return;
  }
}

/** CreateMuzzleFlash plays "impact". */
function playMuzzleFlashAnimation(model: GpuOdysseyModel){
  if(model.playAnimation('impact', true)){
    model.animationManager?.update?.(0);
    return;
  }
  try{ model.playAnimation('default', true); }catch(_e){ /* ignore */ }
}

/** @deprecated Use {@link playSpellProjectileTravelAnimation}. */
function playTravelAnimation(model: GpuOdysseyModel){
  playSpellProjectileTravelAnimation(model);
}

/**
 * Traveling bolt instance — updated by Area like SpellCastInstance.
 */
export class CombatProjectile {
  owner: Creature;
  model: GpuOdysseyModel | undefined;
  origin: Vector3 = new Vector3();
  target: Vector3 = new Vector3();
  durationMs: number = 1;
  elapsedMs: number = 0;
  completed: boolean = false;
  disposed: boolean = false;
  /** True while async MDL load is in flight — defer dispose until attach/fail. */
  modelPending: boolean = false;
  /** After late attach, keep emitters alive briefly so trail/timer can seed particles. */
  private holdRemainingMs: number = 0;
  /** Impact sound from ammunitiontypes (played once on arrival). */
  impactSound: string = '';
  private impactPlayed: boolean = false;
  /** Set for a bolt that will be turned back at the defender. */
  secondLeg: ProjectileSecondLeg | undefined;
  /** Defender the bolt keeps aiming at until it is turned back. */
  deflector: GameObject | undefined;
  /** Defender who still has to swing at this bolt. */
  swingBy: Creature | undefined;
  /** Creature the bolt keeps aiming at: the one it hits, or the shooter it goes back to. */
  following: GameObject | undefined;
  /** Mark left where a turned bolt ends. */
  splat: { remainingMs: number, position: Vector3 } | undefined;

  constructor(owner: Creature){
    this.owner = owner;
  }

  flightT(): number {
    return Math.min(1, this.elapsedMs / Math.max(1, this.durationMs));
  }

  syncModelTransform(t?: number){
    if(!this.model) return;
    const u = t ?? this.flightT();
    this.model.position.lerpVectors(this.origin, this.target, u);
    faceAlongFlight(this.model, this.origin, this.target);
  }

  /** Where the bolt is right now. */
  getPosition(out: Vector3 = new Vector3()): Vector3 {
    return out.lerpVectors(this.origin, this.target, this.flightT());
  }

  /**
   * Start the flight away from the defender. Time the bolt had left when a
   * shield stopped it early is added to the second part.
   */
  private beginSecondLeg(){
    const leg = this.secondLeg!;
    this.secondLeg = undefined;
    this.deflector = undefined;
    this.following = leg.follow;
    const leftMs = this.durationMs - this.elapsedMs;
    this.getPosition(this.origin);
    this.target.copy(leg.target);
    this.durationMs = Math.max(1, leg.durationMs + Math.max(0, leftMs));
    this.elapsedMs = Math.max(0, -leftMs);
    if(leg.turnVfx){
      spawnWorldImpactVfx(leg.turnVfx, this.origin.clone(), this.owner?.context);
    }
  }

  private updateDefenderSwing(){
    if(!this.swingBy || this.durationMs - this.elapsedMs > DEFLECT_SWING_LEAD_MS) return;
    this.swingBy.playBoltDeflection?.();
    this.swingBy = undefined;
  }

  private updateFlightPath(){
    if(this.deflector){
      getProjectileDeflectPosition(this.deflector, this.target);
      if(this.secondLeg){
        const radius = this.secondLeg.shieldRadius;
        if(this.flightT() >= 1 || (radius > 0 && this.getPosition(_tmpPosition).distanceTo(this.target) <= radius)){
          this.beginSecondLeg();
        }
      }
    }
    if(this.following && !this.following.destroyed){
      getProjectileImpactPosition(this.following, this.target);
    }
  }

  attachModel(model: GpuOdysseyModel){
    this.modelPending = false;
    this.model = model;
    // This bolt flies and animates it.
    model.animatedByOwner = true;
    const t = this.flightT();
    this.syncModelTransform(t);
    // Matrix must be current before any emitter tick (Inherit/trail world samples).
    this.model.updateMatrixWorld(true);
    GameState.group.effects.add(model);
    if(t >= 1){
      this.beginImpactHold(120);
    }else{
      playTravelAnimation(model);
      // Seed emitters once with live birthRate controllers + current bolt matrix
      // (async attach can land mid-frame after area projectile update already ran).
      this.model.update?.(0);
    }
  }

  private beginImpactHold(ms: number){
    if(this.impactPlayed){
      this.holdRemainingMs = Math.max(this.holdRemainingMs, ms);
      return;
    }
    this.impactPlayed = true;
    if(this.model){
      playImpactAnimation(this.model);
    }
    if(this.impactSound){
      playShotSound(this.impactSound, this.target, this.owner);
    }
    this.holdRemainingMs = Math.max(ms, 200);
  }

  update(delta: number = 0){
    if(this.disposed) return;

    if(this.splat){
      this.splat.remainingMs -= delta * 1000;
      if(this.splat.remainingMs <= 0){
        spawnGroundMark(this.splat.position, this.owner?.context);
        this.splat = undefined;
      }
    }

    if(this.holdRemainingMs > 0){
      if(this.model){
        this.syncModelTransform(1);
        this.model.updateMatrixWorld(true);
        this.model.update?.(delta);
      }
      this.holdRemainingMs -= delta * 1000;
      if(this.holdRemainingMs <= 0){
        this.completed = true;
        this.dispose();
      }
      return;
    }

    if(this.completed) return;

    this.elapsedMs += delta * 1000;
    this.updateDefenderSwing();
    this.updateFlightPath();
    const t = this.flightT();

    if(this.model){
      this.syncModelTransform(t);
      this.model.updateMatrixWorld(true);
      this.model.update?.(delta);
    }

    if(t >= 1){
      // Wait for pending async load so short flights are not silently skipped.
      if(this.modelPending && !this.model){
        return;
      }
      // SetAnimation(2) → impact01; hold so impact + trail can finish.
      if(this.model){
        this.beginImpactHold(120);
        return;
      }
      this.completed = true;
      this.dispose();
    }
  }

  dispose(){
    if(this.disposed) return;
    this.disposed = true;
    this.completed = true;
    this.modelPending = false;
    this.holdRemainingMs = 0;
    if(this.model){
      try{
        if(this.model.parent) this.model.parent.remove(this.model);
        this.model.dispose();
      }catch(_e){ /* ignore */ }
      this.model = undefined;
    }
  }
}

/**
 * A parried bolt flies to the defender and off to the attack's ranged target, a
 * returned one flies back to the shooter, and a reflected one turns at the
 * defender's shield.
 */
function setTurnedBoltPath(projectile: CombatProjectile, attack: CombatAttackData){
  const defender = attack.reactObject;
  const result = attack.attackResult;
  if(!defender) return;
  if(result !== AttackResult.PARRIED && result !== AttackResult.DEFLECTED && result !== AttackResult.REFLECTED) return;

  projectile.deflector = defender;
  // A shield turns the bolt by itself.
  if(result !== AttackResult.REFLECTED) projectile.swingBy = defender as Creature;
  if(result === AttackResult.DEFLECTED){
    projectile.secondLeg = {
      target: getProjectileImpactPosition(projectile.owner),
      durationMs: projectile.durationMs,
      follow: projectile.owner,
      shieldRadius: 0,
    };
  }else{
    const end = projectile.target.clone();
    const reflected = result === AttackResult.REFLECTED;
    const shield = reflected
      ? GameState.SWRuleSet?.forceShields?.[getActiveForceShield(defender as Creature)]
      : undefined;
    projectile.secondLeg = {
      target: end,
      durationMs: attack.deflectedTravelMs,
      shieldRadius: shield?.getRadius((defender as Creature).appearance) ?? 0,
      turnVfx: reflected ? VFX_COM_SHIELD_REFLECT : undefined,
    };
    projectile.splat = { remainingMs: attack.deflectedTravelMs, position: end.clone() };
  }
  getProjectileDeflectPosition(defender, projectile.target);
}

/**
 * Spawn bolt + play ShotSound at muzzle time
 * (SafeProjectile projectile message handler).
 */
export function spawnCombatProjectile(
  owner: Creature,
  attack: CombatAttackData
): CombatProjectile | undefined {
  if(!owner || !attack?.rangedAttack) return undefined;

  const weapon = (attack.attackWeapon ||
    (attack.weaponAttackType === 2 ? owner.equipment?.LEFTHAND : owner.equipment?.RIGHTHAND)
  ) as Item | undefined;

  const ammo = getAmmunitionTypeRow(weapon);
  if(!ammo) return undefined;

  // The Power Blast feats use the ammunition's second look and sounds.
  const variant = attack.projectileVariant ? 1 : 0;
  const modelResRef = pickRowResRef(ammo as any, `model${variant}`);
  const shotSound = pickRowResRef(ammo as any, `shotsound${variant}`);

  const offHand = attack.weaponAttackType === 2;
  const muzzleHook = findMuzzleHook(owner, offHand, _tmpOrigin);

  _tmpTarget.set(
    attack.rangedTargetX || 0,
    attack.rangedTargetY || 0,
    attack.rangedTargetZ || 0
  );
  // If target coords unset, aim at react impact height (z+1.25)
  if(_tmpTarget.lengthSq() < 0.0001 && attack.reactObject){
    getProjectileImpactPosition(attack.reactObject, _tmpTarget);
  }

  sharedVisuals()?.bolt(owner, attack, _tmpTarget);
  playShotSound(shotSound, _tmpOrigin, owner);

  const projectile = new CombatProjectile(owner);
  projectile.origin.copy(_tmpOrigin);
  projectile.target.copy(_tmpTarget);
  projectile.durationMs = Math.max(1, attack.reaxnDelay || 1);
  projectile.impactSound = pickRowResRef(ammo as any, `impactsound${variant}`);
  if(HIT_RESULTS.has(attack.attackResult)) projectile.following = attack.reactObject;
  setTurnedBoltPath(projectile, attack);

  const area = owner.area;
  if(area?.attachCombatProjectile){
    area.attachCombatProjectile(projectile);
  }

  if(modelResRef){
    projectile.modelPending = true;
    MDLLoader.loader.load(modelResRef).then((mdl: OdysseyModel) => {
      if(projectile.disposed){
        projectile.modelPending = false;
        return;
      }
      GameModels.create(mdl, { context: owner.context || GameState }).then(async (model: GpuOdysseyModel) => {
        if(projectile.disposed){
          projectile.modelPending = false;
          try{ model.dispose(); }catch(_e){ /* ignore */ }
          return;
        }
        // Wait for its textures so the first additive samples aren't black / empty.
        try{ await model.ready; }catch(_e){ /* ignore */ }
        if(projectile.disposed){
          projectile.modelPending = false;
          try{ model.dispose(); }catch(_e){ /* ignore */ }
          return;
        }
        projectile.attachModel(model);
      }).catch(() => {
        projectile.modelPending = false;
      });
    }).catch(() => {
      projectile.modelPending = false;
    });
  }

  // Optional muzzle flash VFX (fire-and-forget) — plays "impact"
  const muzzle = pickRowResRef(ammo as any, 'muzzleflash');
  if(muzzle){
    const flashOrigin = _tmpOrigin.clone();
    MDLLoader.loader.load(muzzle).then((mdl: OdysseyModel) => {
      GameModels.create(mdl, { context: owner.context || GameState }).then(async (flash: GpuOdysseyModel) => {
        try{ await flash.ready; }catch(_e){ /* ignore */ }
        showMuzzleFlash(flash, muzzleHook, flashOrigin);
      }).catch(() => {});
    }).catch(() => {});
  }

  return projectile;
}

/**
 * Legacy helper used by Item.castAmmunitionAtTarget.
 */
export function castAmmunitionProjectile(
  caster: GameObject,
  target: GameObject,
  weapon: Item
): void {
  if(!caster || !weapon) return;
  const creature = caster as Creature;
  if(!creature.combatRound && !creature.model) return;

  const impact = getProjectileImpactPosition(target);
  const fake = {
    rangedAttack: true,
    attackWeapon: weapon,
    weaponAttackType: 1,
    reaxnDelay: 0,
    rangedTargetX: impact.x,
    rangedTargetY: impact.y,
    rangedTargetZ: impact.z,
    reactObject: target,
  } as CombatAttackData;

  if(target && caster.position){
    const dist = caster.position.distanceTo(target.position);
    fake.reaxnDelay = Math.max(1, Math.floor(dist * (1000 / 42)));
  }else{
    fake.reaxnDelay = 200;
  }

  spawnCombatProjectile(creature, fake);
}
