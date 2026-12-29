import { isRemotelyPlayed } from "@engine/multiplayer/multiplayerRole";
import type { Creature } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { GFFStruct } from "@core/resource/GFFStruct";
import { Dice } from "@core/utility/Dice";
import { OdysseyModelAnimation } from "@engine/odyssey";
import { CombatActionType } from "@core/enums/combat/CombatActionType";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import { ModuleCreatureArmorSlot } from "@core/enums/module/ModuleCreatureArmorSlot";
import { TextSprite3DType } from "@engine/enums/engine/TextSprite3DType";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { CombatFeatType } from "@core/enums/combat/CombatFeatType";
import { AttackResult } from "@core/enums/combat/AttackResult";
import { LightsaberForm } from "@core/enums/combat/LightsaberForm";
import { WeaponWield } from "@core/enums/combat/WeaponWield";
import { ActionType } from "@core/enums/actions/ActionType";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { WeaponType } from "@core/enums/combat/WeaponType";
import { DamageType } from "@core/enums/combat/DamageType";
import { DiceType } from "@core/enums/combat/DiceType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { TextSprite3D } from "@engine/render/TextSprite3D";
import { CombatAttackData } from "@engine/combat/CombatAttackData";
import type { CombatRoundAction } from "@engine/combat/CombatRoundAction";
import type { LastRound } from "@engine/combat/CombatData";
import { CombatRoundAction as CombatRoundActionClass, rangedAttackClipName } from "@engine/combat/CombatRoundAction";
import { queueAttackActions } from "@engine/combat/attackActionQueue";
import { duelLog, duelWho } from "@engine/combat/duelDebug";
import { resolveChoreographedState, resolveCreatureCombatMeleeAnimation } from "@engine/combat/combatDueling";
import { shouldEndRoundOnPauseExpiry, shouldSnapCombatReady } from "@engine/combat/combatRoundPause";
import {
  getActiveForceShield,
  getProjectileImpactPosition,
  isShieldStoppedAmmunition,
  spawnCombatProjectile,
} from "@engine/combat/CombatProjectile";
import { getPathPersonalSpace } from "@engine/combat/attackRange";
import {
  spawnGroundMark,
} from "@engine/combat/rangedImpactVfx";
import { playHitFlinch, playHitSparks } from "@engine/combat/hitSparks";
import { showsNumbersFor } from "@engine/combat/floatingNumbers";
import { playSpecialAttackVisual } from "@engine/combat/specialAttackVisuals";
import { hasVisualLos } from "@engine/pathfinding/visualLos";
import { GameState } from "@engine/runtime/GameState";
import { getAttackEffectBonus } from "@engine/effects/effectBonuses";
import { SSFType } from "@core/enums/resource/SSFType";
import type { SWAnimation } from "@engine/rules/SWAnimation";
import { BLASTER_DAMAGE_FLAG, isUnableToDeflect } from "@engine/combat/deflectionRules";
import { getSlotAttackType } from "@engine/items/equippedItemEffects";
import {
  countFuryKill,
  getCrushOppositionBonus,
  getDualStrikeBonus,
  getInspireFollowersBonus,
  getPlayerCharismaBonus,
  getTargetingFeat,
} from "@engine/combat/tslAttackBonuses";
import { createWeaponFeatEffects } from "@engine/combat/weaponFeatEffects";
import { createWeaponOnHitEffects } from "@engine/combat/weaponOnHitEffects";
import { AutoPauseState } from "@engine/enums/engine/AutoPauseState";
import { GFFField } from "@core/resource/GFFField";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GameObjectConstant } from "@core/enums/module/GameObjectConstant";
import type { TalentFeat } from "@engine/talents";
import {
  AttackPart,
  DeflectionPart,
  StateResult,
  createAttackLog,
  duringAttack,
  logAttack,
  queueWaitingFeedback,
  sendFeedbackTo,
  sendFeedbackToBoth,
  type LogPart,
} from "@engine/combat/combatLog";
import { wouldHurt } from "@engine/combat/damageMitigation";
import { damageTypeFlagToChannel } from "@engine/combat/damageBonus";
import { getDifficultyOptMultiplier } from "@engine/combat/difficultySettings";
import { tlkText } from "@engine/world/tlkTokens";
import { formatAttackSummaryFeedback, AttackSummaryStrRef } from "@engine/combat/attackSummaryFeedback";
import {
  lookupCombatObjectById,
  normalizeCombatObjectId,
} from "@engine/combat/combatObjectId";
import { Vector3 } from "@math";

import { isCreature } from "@engine/module/guards/isCreature";
import { isAttackAnimation } from "@engine/module/animation/animation2daFlag";
import { isItem } from "@engine/module/guards/isItem";

/** reaxn_delay ≈ distance * (1000/42) ms. */
export const PROJECTILE_TRAVEL_MS_PER_UNIT = 1000 / 42;

/** VFX_COM_PARRY — ResolveOnHitVisuals int 0xFB7 for attack_result 8..10. */
export const VFX_COM_PARRY_DEFLECT = 0xfb7; // 4023

export type PrunableCombatAction = {
  actionType: CombatActionType | number;
  target?: { isDead?: () => boolean } | null;
};

export type MeleeReactionPlayback =
  | { mode: 'mapped' }
  | { mode: 'setAnimationState' };

export type WeaponDischargeInfo = {
  rowLabel: string;
  shots: number;
  hits: number;
  switchMask: string;
  /** Per-shot muzzle times in ms (shot1..shotN). */
  shotTimes: number[];
};

/**
 * ResolveRangedAttack packs every discharge into sub_attacks;
 * shots without an AttackList roll are visual-only (ResolveRangedMiss).
 */
export type PendingDischargeVisual = {
  /** ms until muzzle spawn (counts down). */
  muzzleRemainingMs: number;
  /** Projectile flight duration after muzzle. */
  travelMs: number;
  weaponAttackType: number;
  attackWeapon?: Item;
  rangedTargetX: number;
  rangedTargetY: number;
  rangedTargetZ: number;
  reactObject?: GameObject;
  attackResult: AttackResult;
  projectileVariant: number;
};

const SPELL_FORCE_DEFLECTION = 162;
const SPELL_FORCE_REDIRECTION = 163;
const CLASS_JEDI_WEAPONMASTER = 11;

/** The weapon in hand cannot hurt this target. */
const HITS = [AttackResult.HIT_SUCCESSFUL, AttackResult.CRITICAL_HIT, AttackResult.AUTOMATIC_HIT];
const FEEDBACK_WEAPON_INEFFECTIVE = 0x75;
const FEEDBACK_IMMUNE_CRITICAL = 0x7e;
const FEEDBACK_IMMUNE_SNEAK = 0x86;

/**
 * CombatRound class.
 *
 * The CombatRound class manages a single combat round for a GameObject (typically a Creature)
 * It handles the timing and execution of combat actions, including attack rolls, damage calculations, and animations.
 * It also manages the dueling/engagement state between creatures, as well as the pause/resume mechanics.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file CombatRound.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class CombatRound {
  /**
   * The length of a combat round in milliseconds
   */
  static ROUND_LENGTH: number = 3000;

  /** damagehitvisual loop skips BLUDGEONING/PIERCING/SLASHING (0..2). */
  private static DAMAGE_HIT_VISUAL_TYPE_COUNT = 14;

  static filterLiveAttackActions<T extends PrunableCombatAction>(
    list: T[]
  ): T[] {
    return list.filter((action) => {
      if(
        action.actionType !== CombatActionType.ATTACK &&
        action.actionType !== CombatActionType.ATTACK_USE_FEAT
      ){
        return true;
      }
      const t = action.target;
      if(!t) return false;
      if(typeof t.isDead === 'function' && t.isDead()) return false;
      return true;
    });
  }

  /**
   * Melee damage floaty gate:
   * AddFloatyText only when attacker/damager is GetPlayerCreatureId.
   * DEBUG_COMBAT_FLOATY_ALL_ATTACKERS restores pre-alignment (any attacker).
   */
  static shouldShowCombatFloaty(attacker: GameObject | undefined): boolean {
    return showsNumbersFor(attacker);
  }

  /**
   * ResolveMeleeAnimations reaction gate:
   * target has combatRound && attacker.engaged &&
   * (CheckActionLengthAtTime || resultsCalculated).
   */
  static canSyncMeleeReaction(opts: {
    engaged: boolean;
    resultsCalculated: boolean;
    hasTargetCombatRound: boolean;
    checkActionLengthOk: boolean;
  }): boolean {
    return !!(
      opts.hasTargetCombatRound &&
      opts.engaged &&
      (opts.checkActionLengthOk || opts.resultsCalculated)
    );
  }

  /**
   * ResolveRangedAnimations play gate:
   * CheckActionLengthAtTime && attacker.engaged.
   */
  static canSyncRangedReaction(opts: {
    attackerEngaged: boolean;
    hasTargetCombatRound: boolean;
    checkActionLengthOk: boolean;
  }): boolean {
    return !!(
      opts.hasTargetCombatRound &&
      opts.attackerEngaged &&
      opts.checkActionLengthOk
    );
  }

  static pickMeleeReaction(result: AttackResult): number {
    if(
      result === AttackResult.HIT_SUCCESSFUL ||
      result === AttackResult.CRITICAL_HIT ||
      result === AttackResult.AUTOMATIC_HIT
    ){
      return ModuleCreatureAnimState.DAMAGE;
    }
    if(
      result === AttackResult.PARRIED ||
      result === AttackResult.DEFLECTED ||
      result === AttackResult.REFLECTED
    ){
      return ModuleCreatureAnimState.PARRY;
    }
    if(
      result === AttackResult.MISS ||
      result === AttackResult.ATTACK_RESISTED ||
      result === AttackResult.ATTACK_FAILED
    ){
      return ModuleCreatureAnimState.DODGE;
    }
    return ModuleCreatureAnimState.READY;
  }

  static pickRangedReaction(opts: {
    anyHit: boolean;
    targetLightsaberEquipped: boolean;
    targetCastingBusy: boolean;
    targetEngaged: boolean;
  }): number {
    if(
      !opts.anyHit &&
      !opts.targetLightsaberEquipped &&
      !opts.targetCastingBusy &&
      opts.targetEngaged
    ){
      return ModuleCreatureAnimState.DODGE;
    }
    return ModuleCreatureAnimState.READY;
  }

  static rangedAttackHadLandingHit(
    results: Array<AttackResult | number | undefined | null>
  ): boolean {
    for(let i = 0; i < results.length; i++){
      const r = results[i];
      if(
        r === AttackResult.HIT_SUCCESSFUL ||
        r === AttackResult.CRITICAL_HIT ||
        r === AttackResult.AUTOMATIC_HIT
      ){
        return true;
      }
    }
    return false;
  }

  static isRangedDodgeBlockedAnimation(anim: number): boolean {
    const param = anim | 0;
    if(param < 0x2758){
      if(param < 0x2756){
        if(param < 0x271f){
          return false;
        }
        if(param > 0x2724 && param !== 0x274d){
          return false;
        }
      }
      return true;
    }
    if(param !== 0x28a1 && param !== 11000){
      return false;
    }
    return true;
  }

  static resolveMeleeReactionPlayback(
    mappedClip: unknown
  ): MeleeReactionPlayback {
    return mappedClip ? { mode: 'mapped' } : { mode: 'setAnimationState' };
  }

  private static parseIntCell(raw: unknown, fallback: number = 0): number {
    if(raw === null || raw === undefined || raw === '****') return fallback;
    const n = typeof raw === 'number' ? raw : parseInt(String(raw), 10);
    return Number.isFinite(n) ? n : fallback;
  }

  /**
   * Map combat animation name (e.g. b5a1) → weapondischarge row label.
   * GetWeaponDischargeRow.
   */
  static getWeaponDischargeRowLabel(
    creature: Creature,
    animName: string
  ): string | undefined {
    if(!animName) return undefined;

    const animRow = CombatRound.OdysseyModelAnimationGetRow(animName);
    if(!animRow) return undefined;

    const baseLabel = String(animRow.__rowlabel ?? animRow.__index ?? '');
    if(!baseLabel) return undefined;

    const table = GameState.TwoDAManager?.datatables?.get('weapondischarge');
    if(!table) return baseLabel;

    const baseRow = CombatRound.findDischargeRow(table, baseLabel);
    const droidFlag = baseRow
      ? CombatRound.parseIntCell(baseRow.droid ?? baseRow.Droid, 0)
      : 0;

    if(droidFlag !== 0){
      const race = String(creature?.getAppearance?.()?.race ?? '').replace(/\0[\s\S]*$/g, '').trim();
      if(race && race !== '****'){
        const prefix = CombatRound.getDroidDischargePrefix(race, baseLabel);
        if(prefix){
          return `${prefix}_${baseLabel}`;
        }
      }
    }else if(creature?.appearance === 3){
      const prefixed = `3_${baseLabel}`;
      if(CombatRound.findDischargeRow(table, prefixed)){
        return prefixed;
      }
    }

    return baseLabel;
  }

  /** droiddischarge.2da: row = appearance.race, column = anim row label → numeric prefix. */
  private static getDroidDischargePrefix(
    race: string,
    animLabel: string
  ): string | undefined {
    const table: any = GameState.TwoDAManager?.datatables?.get('droiddischarge');
    if(!table) return undefined;

    let row = table.getByID?.(race);
    if(!row){
      for(let i = 0, len = table.RowCount || 0; i < len; i++){
        const r = table.rows[i];
        if(r && String(r.__rowlabel).toLowerCase() === race.toLowerCase()){
          row = r;
          break;
        }
      }
    }
    if(!row) return undefined;

    const raw = row[animLabel] ?? row[String(animLabel)];
    if(raw === null || raw === undefined || raw === '****') return undefined;
    const prefix = String(raw).trim();
    return prefix || undefined;
  }

  private static OdysseyModelAnimationGetRow(name: string): any {
    const animations2DA = GameState.TwoDAManager?.datatables?.get('animations');
    if(!animations2DA) return undefined;
    for(let i = 0, len = animations2DA.RowCount; i < len; i++){
      const row = animations2DA.rows[i];
      if(row?.name?.toLowerCase?.() === name.toLowerCase()){
        return row;
      }
    }
    return undefined;
  }

  private static findDischargeRow(table: any, label: string): any {
    if(!table) return undefined;
    const byId = table.getByID?.(label) || table.getByID?.(Number(label));
    if(byId) return byId;
    for(let i = 0, len = table.RowCount || 0; i < len; i++){
      const row = table.rows[i];
      if(row && String(row.__rowlabel) === String(label)){
        return row;
      }
    }
    return undefined;
  }

  static getWeaponDischargeInfo(
    creature: Creature,
    animName: string
  ): WeaponDischargeInfo | undefined {
    const rowLabel = CombatRound.getWeaponDischargeRowLabel(creature, animName);
    if(!rowLabel) return undefined;

    const table = GameState.TwoDAManager?.datatables?.get('weapondischarge');
    const row = CombatRound.findDischargeRow(table, rowLabel);
    if(!row) return undefined;

    const shots = Math.max(0, CombatRound.parseIntCell(row.shots ?? row.Shots, 0));
    const hits = Math.max(0, CombatRound.parseIntCell(row.hits ?? row.Hits, 0));
    const switchMask = String(row.switchmask ?? row.SwitchMask ?? '');
    const shotTimes: number[] = [];
    for(let i = 1; i <= Math.max(shots, 12); i++){
      const key = `shot${i}`;
      const raw = row[key] ?? row[`Shot${i}`];
      if(raw === null || raw === undefined || raw === '****'){
        if(i > shots) break;
        shotTimes.push(0);
        continue;
      }
      shotTimes.push(CombatRound.parseIntCell(raw, 0));
    }

    if(shots <= 0){
      return undefined;
    }

    return { rowLabel, shots, hits, switchMask, shotTimes };
  }

  static pickAttackShotIndices(shots: number, attackCount: number): number[] {
    const indices: number[] = [];
    let remainingShots = Math.max(0, shots);
    let remainingAttacks = Math.max(0, attackCount);
    for(let i = 0; i < shots; i++){
      if(remainingShots <= 0) break;
      if(remainingAttacks > 0 && (Math.floor(Math.random() * remainingShots) < remainingAttacks)){
        remainingAttacks--;
        indices.push(i);
      }
      remainingShots--;
    }
    return indices;
  }

  /** ResolveRangedHit / Miss: reaxn_delay = |Δpos| * 23.809525 */
  static getProjectileTravelDelayMs(
    from: Vector3,
    to: Vector3
  ): number {
    const dist = from.distanceTo(to);
    return Math.max(0, Math.floor(dist * PROJECTILE_TRAVEL_MS_PER_UNIT));
  }

  /**
   * ResolveProjectileMissLocation
   * lateral miss beside target (perspace * 2/3), optional wide scatter when
   * attack_result == 10, then eye→far ray with visual LOS / hasVisualLos.
   */
  static getProjectileMissLocation(
    attacker: GameObject,
    target: GameObject,
    attackResult?: number
  ): Vector3 {
    if(!target){
      return attacker.position.clone();
    }

    // defaults when target is not a creature
    let lateralScale = 0.40002003;
    let scatterMul = 1.0;

    if(isCreature(target)){
      lateralScale = getPathPersonalSpace(target) * 0.6667;
      // Reflected: scattered sideways by the sum of three rand%3
      if(attackResult === AttackResult.REFLECTED){
        scatterMul =
          (Math.floor(Math.random() * 3)) +
          (Math.floor(Math.random() * 3)) +
          (Math.floor(Math.random() * 3));
      }
    }

    // Direction target → attacker, then cross(up) for a side miss
    const toAttacker = new Vector3().subVectors(attacker.position, target.position);
    const distSq = toAttacker.lengthSq();
    if(distSq > 1e-8){
      toAttacker.normalize();
    }else{
      toAttacker.set(1, 0, 0);
    }
    const perp = new Vector3().crossVectors(toAttacker, new Vector3(0, 0, 1));
    // : flip when (rand & 1) != 0
    if((Math.floor(Math.random() * 2) & 1) !== 0){
      perp.negate();
    }
    perp.multiplyScalar(scatterMul);

    const missBeside = new Vector3(
      target.position.x + perp.x * lateralScale,
      target.position.y + perp.y * lateralScale,
      target.position.z + perp.z * lateralScale
    );

    // Z variance from distance² * 0.015
    const zRange = distSq * 0.015;
    const eye = new Vector3(
      attacker.position.x,
      attacker.position.y,
      attacker.position.z + 1.5
    );
    const dir = new Vector3(
      missBeside.x - eye.x,
      missBeside.y - eye.y,
      ((1.5 - zRange * (2 / 3)) + Math.random() * zRange * 0.75 + missBeside.z) - eye.z
    );
    if(dir.lengthSq() > 1e-8){
      dir.normalize();
    }else{
      dir.set(1, 0, 0);
    }
    const far = eye.clone().addScaledVector(dir, 1000);

    const hitPoint = new Vector3();
    const area = attacker.area;
    if(area && typeof hasVisualLos === 'function'){
      const clear = hasVisualLos(area, eye, far, {
        ignoreSource: attacker,
        ignoreObject: target,
        eyeHeight: 0,
        hitPoint,
      });
      if(clear){
        return far;
      }
      if(hitPoint.lengthSq() > 0){
        return hitPoint;
      }
    }

    // No LOS helper / no hit — use the beside-target miss point
    return missBeside;
  }

  /** SwitchMask digit for discharge hand (0/1) at shot index. */
  static getWeaponDischargeHand(switchMask: string, shotIndex: number): number {
    if(!switchMask || switchMask === '****') return 0;
    const ch = switchMask.charAt(shotIndex);
    const n = parseInt(ch, 10);
    return Number.isFinite(n) ? n : 0;
  }

  private static readDamageHitVisualId(
    damageTypeIndex: number,
    ranged: boolean
  ): number {
    const table = GameState.TwoDAManager?.datatables?.get('damagehitvisual');
    const row = table?.getByID?.(damageTypeIndex) || table?.rows?.[damageTypeIndex];
    if(!row) return 0;

    const raw = ranged
      ? (row.rangedeffect ?? row.RangedEffect)
      : (row.visualeffect ?? row.VisualEffect);
    if(raw === null || raw === undefined || raw === '****') return 0;

    const n = typeof raw === 'number' ? raw : parseInt(String(raw), 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  private static applyInstantVisualEffect(
    target: GameObject,
    vfxId: number,
    creator?: GameObject
  ): void {
    if(!target || !vfxId || !GameState.GameEffectFactory?.EffectVisualEffect) return;
    const vfx = new GameState.GameEffectFactory.EffectVisualEffect();
    if(creator) vfx.setCreator(creator);
    vfx.setDurationType(GameEffectDurationType.INSTANT);
    vfx.setInt(0, vfxId);
    vfx.initialize();
    target.addEffect(vfx, GameEffectDurationType.INSTANT, 0);
  }

  /**
   * ResolveOnHitVisuals + ranged miss impact.
   * Call from CombatRound.signalAttackResult for every attack.
   */
  static resolveOnHitVisuals(
    attack: CombatAttackData,
    owner: Creature
  ): void {
    if(!attack) return;

    const target = attack.reactObject;
    const ranged = !!attack.rangedAttack;
    // Something that can't be hurt shows no wound and turns nothing back.
    const visible = !!target && !target.plot;

    // Per damage channel (skip physical 0..2) — VisualEffect / RangedEffect
    if(visible){
      for(let i = 0; i < CombatRound.DAMAGE_HIT_VISUAL_TYPE_COUNT; i++){
        if(i === 0 || i === 1 || i === 2) continue;
        const amount = attack.damageList[i]?.damageValue ?? -1;
        if(amount <= 0) continue;

        const vfxId = CombatRound.readDamageHitVisualId(i, ranged);
        if(vfxId > 0){
          CombatRound.applyInstantVisualEffect(target, vfxId, owner);
        }
      }
    }

    // Only a bolt sent back at the shooter flashes, not one merely blocked.
    if(visible && attack.attackResult === AttackResult.DEFLECTED){
      CombatRound.applyInstantVisualEffect(target, VFX_COM_PARRY_DEFLECT, target);
    }

    // Ranged miss ground splat (ResolveProjectileMissImpact)
    if(ranged && attack.attackResult === AttackResult.MISS){
      const pos = new Vector3(
        attack.rangedTargetX,
        attack.rangedTargetY,
        attack.rangedTargetZ
      );
      spawnGroundMark(pos, owner?.context);
    }
  }

  owner: GameObject;

  /** Weapon in the hand that fires the shot being resolved. */
  private dischargeWeapon: Item | undefined;

  roundStarted: boolean = false;
  attackID: number = 0;
  attackGroup: number = 0;
  spellCastRound: boolean = false;
  /**
   * The Force power cast in this round, 0 for an item use, undefined when
   * neither. Kept apart from the order, which is dropped once the cast is done.
   */
  castPowerId?: number;
  deflectArrow: boolean = true;
  weaponSucks: boolean = false;
  dodgeTarget: GameObject;
  /** Saved DodgeTarget DWORD for deferred resolve. */
  dodgeTargetObjectId: number = 0;
  /**
   * Attack target this round was started against. Kept between rounds so the
   * end of the round can tell whether it died (switch to the nearest enemy).
   */
  attackTarget: GameObject;
  /** Pending retarget request, consumed by the next physical attack. */
  newAttackTarget: GameObject;
  /**
   * Set by the player's Disengage. The round still runs out, but its end does
   * not queue a new attack: Disengage removed the combat action that would
   * carry it out. Cleared by the next attack order or round start.
   */
  disengaged: boolean = false;
  /** Saved NewAttackTarget DWORD for deferred resolve. */
  newAttackTargetObjectId: number = 0;
  /** Swing used for the last melee attack, so a duel doesn't repeat it. */
  lastSwing: number = -1;
  engaged: boolean = false; // ResolveEngagedState / StartCombatRound
  master: boolean = false; // ResolveMasterState — drives duel pair
  masterID: GameObject; // creature that owns this duel group
  /** Saved MasterID DWORD for deferred resolve. */
  masterIDObjectId: number = 0;
  /** Duel slave when this round is master. */
  duelPartner: GameObject;
  /** Saved DuelPartner DWORD (TSL) for deferred resolve. */
  duelPartnerObjectId: number = 0;

  roundPaused: boolean = false;
  roundPausedBy: GameObject;
  /** Saved RoundPausedBy DWORD for deferred resolve. */
  roundPausedByObjectId: number = 0;
  infinitePause: boolean = false;
  /** True when the round started from a scripted (CutsceneAttack) action. */
  resultsCalculated: boolean = false;
  pauseTimer: number = 0;
  timer: number = 0;
  roundLength: number = 0;
  overlapAmount: number = 0;
  bleedTimer: number = 0;
  /**
   * Round actions (attack or cast) begun this round. The combat queue hands
   * out its next action only while this is 0, so queued actions take one round
   * each.
   */
  actionsBegun: number = 0;

  currentAttack: number = 0;
  parryIndex: number = 0;
  numAOOs: number = 1; //Attacks of Opportunity - unused (AOO stub)
  numCleaves: number = 1; //Cleave Attacks - unused (AOO stub)
  onHandAttacks: number = 0;
  offHandAttacks: number = 0;
  /**
   * Discharge-only visual bolts (shots without AttackList rolls).
   * Heavy / rifle weapondischarge rows fire Shots > attack count.
   */
  pendingDischargeVisuals: PendingDischargeVisual[] = [];
  /** Where those bolts will strike the ground, and when. */
  private pendingGroundImpacts: { remainingMs: number, position: Vector3 }[] = [];
  /** @deprecated Prefer onHandAttacks (CalculateOnHandAttacks). Kept for save compat. */
  additionalAttacks: number = 0;
  effectAttacks: number = 0;
  parryActions: number = 0;
  offHandTaken: boolean = false;
  extraTaken: boolean = false;

  attackList: CombatAttackData[] = [];
  specialAttackList: any[] = []; // (?)
  /** special_attack_id_list (SpecAttackIdList GFF). */
  specialAttackIdList: number[] = [];
  scheduledActionList: CombatRoundAction[] = [];
  action: CombatRoundAction;

  /** Last position while PhysicalAttacks held on blocked LOS. */
  losStuckPosition: Vector3 | undefined;

  constructor(owner: GameObject){
    this.owner = owner;
    this.initialize();
  }

  /**
   * Initialize the combat round
   */
  initialize(){
    this.roundStarted = false;
    this.spellCastRound = false;
    this.deflectArrow = true;
    this.weaponSucks = false;
    this.dodgeTarget = undefined;
    this.dodgeTargetObjectId = 0;
    this.attackTarget = undefined;
    this.newAttackTarget = undefined;
    this.newAttackTargetObjectId = 0;
    this.engaged = false;
    this.master = false;
    this.masterID = undefined;
    this.masterIDObjectId = 0;
    this.duelPartner = undefined;
    this.duelPartnerObjectId = 0;
    this.roundPaused = false;
    this.roundPausedBy = undefined;
    this.roundPausedByObjectId = 0;
    this.infinitePause = false;
    this.resultsCalculated = false;
    this.pauseTimer = 0;
    this.timer = 0;
    this.roundLength = CombatRound.ROUND_LENGTH;
    this.overlapAmount = 0;
    this.bleedTimer = 0;
    this.actionsBegun = 0;
    this.currentAttack = 0;
    this.attackID = 0;
    this.attackGroup = 0;
    this.parryIndex = 0;
    this.numAOOs = 1;
    this.numCleaves = 1;
    this.onHandAttacks = 1;
    this.offHandAttacks = 0;
    this.additionalAttacks = 0;
    this.effectAttacks = 0;
    this.parryActions = 0;
    this.offHandTaken = false;
    this.extraTaken = false;
    this.pendingDischargeVisuals.length = 0;
    this.attackList = new Array(5);
    for(let i = 0; i < 5; i++){
      this.attackList[i] = new CombatAttackData();
    }
  }

  /**
   * Master releases duel slave — clears infinitePause / engaged link.
   * Shared by endCombatRound and startCombatRound role changes so a stolen
   * master cannot leave a prior slave paused forever.
   *
   * By now the slave may be leading a duel of its own. It keeps that role, or
   * the fighter it holds would never be let go.
   */
  releaseDuelSlave(){
    if(!this.master || !this.duelPartner?.combatRound){
      return;
    }
    duelLog(this.owner, 'round:release-slave', { slave: duelWho(this.duelPartner) });
    const slave = this.duelPartner.combatRound;
    slave.roundPaused = false;
    slave.roundPausedBy = undefined;
    slave.infinitePause = false;
    slave.pauseTimer = 0;
    slave.engaged = false;
    slave.masterID = undefined;
    if(!slave.master) slave.duelPartner = undefined;
  }

  /**
   * StartCombatRound.
   * @param target - Attack target (also dodge_target / lock orientation)
   * @param engaged - ResolveEngagedState result
   * @param master - ResolveMasterState result
   * @param featId - combat feat id for CalculateOnHandAttacks
   */
  startCombatRound(
    target: GameObject | undefined,
    engaged: boolean = false,
    master: boolean = false,
    featId: number = 0
  ){
    if(!isCreature(this.owner)) return;

    const owner: Creature = this.owner as any;
    this.disengaged = false;
    if(target) owner.setFacingLock?.(target);

    // Release any prior duel slave before overwriting master/engaged.
    // Otherwise becoming someone else's slave clears master first and
    // endCombatRound skips release — orphaning infinitePause on the old slave.
    // Skip when duelPartner already is the new target: either the same duel
    // restart, or that partner has just taken the lead. A round that neither
    // leads nor joins a duel lets even that partner go.
    if(
      this.master && this.duelPartner?.combatRound &&
      (this.duelPartner !== target || (!engaged && !master))
    ){
      this.releaseDuelSlave();
      this.duelPartner = undefined;
    }

    this.engaged = !!engaged;
    this.master = !!master;

    duelLog(owner, 'round:start', {
      target: duelWho(target),
      engaged: this.engaged,
      master: this.master,
      featId,
      cutscene: !!this.action?.resultsCalculated,
    });

    // : engaged slave re-enters via end combat round mid-start.
    // endCombatRound clears engaged/master, so re-apply the slave flags —
    // otherwise the master's ResolveMeleeAnimations sees engaged=false later.
    if(this.engaged && !this.master){
      const savedAction = this.action;
      this.endCombatRound({ skipQueueAttackActions: true, reentryRoundStarted: this.roundStarted });
      this.action = savedAction;
      this.engaged = true;
      this.master = false;
    }

    if(!this.master){
      this.masterID = target;
      // Slave re-entry endCombatRound clears duelPartner; re-link to master.
      this.duelPartner = this.engaged && target ? target : undefined;
    }else{
      this.masterID = owner;
      if(this.engaged && target){
        const partnerRound = target.combatRound;
        // Master start runs before the target's slave startCombatRound.
        // If the target is still master of someone else, release that slave
        // before we overwrite target.duelPartner (otherwise they stay infinitePaused).
        if(
          partnerRound?.master &&
          partnerRound.duelPartner &&
          partnerRound.duelPartner !== owner
        ){
          partnerRound.releaseDuelSlave();
        }
        this.duelPartner = target;
        if(partnerRound){
          partnerRound.masterID = this.masterID;
          // Slave's partner is the master (owner), not the slave themselves. One
          // still leading (a grenade doesn't change that) has nobody to let go.
          partnerRound.duelPartner = partnerRound.master ? undefined : owner;
          partnerRound.timer = 0;
        }
      }
    }

    this.roundStarted = true;
    this.timer = 0;
    this.roundPaused = false;
    this.pauseTimer = 0;
    this.roundPausedBy = undefined;
    // Scripted (CutsceneAttack) rounds skip the
    // ResetCombatAnimations READY snap so cutscene poses are preserved.
    this.resultsCalculated = !!this.action?.resultsCalculated;
    this.spellCastRound = false;
    this.castPowerId = undefined;
    this.roundLength = CombatRound.ROUND_LENGTH;
    this.offHandTaken = false;
    this.extraTaken = false;
    this.deflectArrow = true;
    this.weaponSucks = false;
    this.dodgeTarget = target;
    this.pendingDischargeVisuals.length = 0;

    // Round attack target: the target, or none when targeting self.
    // newAttackTarget (pending retarget) is left alone.
    if(target && target !== owner){
      this.attackTarget = target;
    }else{
      this.attackTarget = undefined;
    }

    for(let i = 0; i < 5; i++){
      this.attackList[i]?.reset?.();
    }

    const combatData = owner.combatData;
    if(this.action){
      if(this.action.actionType == CombatActionType.ATTACK){
        combatData.lastAttackTarget = this.action.target || target;
      }else if(
        this.action.actionType == CombatActionType.CAST_SPELL ||
        this.action.actionType == CombatActionType.ITEM_CAST_SPELL
      ){
        this.spellCastRound = true;
      }else if(this.action.actionType == CombatActionType.ATTACK_USE_FEAT){
        // AC penalties at round start; on-hit stun queued in calculateWeaponAttack
        this.action.feat?.impactCaster?.(owner);
        featId = this.action.featId || featId;
      }
    }else if(target){
      combatData.lastAttackTarget = target;
    }

    this.calculateOnHandAttacks(featId);
    this.calculateOffHandAttacks(owner);
  }

  /**
   * @deprecated Prefer startCombatRound(target, engaged, master, featId).
   * Kept for spell/item cast paths that only need a fresh round shell.
   */
  beginCombatRound(){
    const target = this.action?.target;
    let featId = 0;
    if(this.action?.actionType == CombatActionType.ATTACK_USE_FEAT){
      featId = this.action.featId || 0;
    }
    this.startCombatRound(target, false, true, featId);
  }

    /**
   * CalculateOnHandAttacks.
   * Always 1 + effect_attacks; +1 for Flurry / Rapid Shot feat ids, and in TSL
   * +1 for the Juyo form with a lightsaber in hand.
   */
  calculateOnHandAttacks(featId = 0): number {
    const effectBonus = Math.max(0, Math.min(2, this.effectAttacks | 0));
    let count = 1 + effectBonus;
    switch(featId){
      case CombatFeatType.FLURRY:
      case CombatFeatType.IMPROVED_FLURRY:
      case CombatFeatType.MASTER_FLURRY:
      case CombatFeatType.RAPID_SHOT:
      case CombatFeatType.IMPROVED_RAPID_SHOT:
      case CombatFeatType.MASTER_RAPID_SHOT:
        count += 1;
      break;
    }
    if(
      GameState.GameKey == GameEngineType.TSL &&
      isCreature(this.owner) &&
      this.isWieldingLightsaber(this.owner) &&
      this.owner.getCurrentForm() == LightsaberForm.JUYO
    ){
      count += 1;
    }
    this.onHandAttacks = count;
    this.additionalAttacks = Math.max(0, count - 1);
    return this.onHandAttacks;
  }

  /**
   * CalculateOffHandAttacks.
   * Dual-wield when MH weapon size ≤ creature size and OH is a real weapon;
   * else oversized MELEE_TWO_HAND gets one bonus main-hand-style slot.
   */
  calculateOffHandAttacks(creature: Creature): number {
    this.offHandAttacks = 0;
    const mainHand = creature?.equipment.RIGHTHAND;
    if(!mainHand){
      return 0;
    }

    const creatureSize = this.getCreatureSize(creature);
    const mhBase = mainHand.getBaseItem();
    const mhSize = (mhBase?.weaponSize as number) || 0;

    // MH size ≤ creature size: eligible for dual-wield off-hand
    if(mhSize <= creatureSize){
      const offHand = creature.equipment.LEFTHAND;
      if(offHand){
        if(
          offHand.getWeaponType() != WeaponType.INVALID &&
          offHand.getWeaponWield() != WeaponWield.INVALID
        ){
          this.offHandAttacks = 1;
          return 1;
        }
      }
      return 0;
    }

    // MH larger than creature: 2H melee gets a bonus attack slot
    if(mainHand.getWeaponWield() == WeaponWield.TWO_HANDED_SWORD){
      this.offHandAttacks = 1;
      return 1;
    }

    return 0;
  }

  /** Appearance sizecategory (defaults to MEDIUM=3). */
  getCreatureSize(creature: Creature): number {
    return creature.getAppearance()?.sizecategory || 3;
  }

  /** Total attacks this round (on + off). Caps at AttackList length. */
  getTotalAttacks(): number {
    return Math.min(5, (this.onHandAttacks || 0) + (this.offHandAttacks || 0));
  }

  /**
   * End the combat round.
   * end combat round — master clears slave engaged link.
   */
  endCombatRound(options?: {
    skipQueueAttackActions?: boolean;
    /**
     * Engaged-slave restart: whether the round being ended had started.
     * Only a started round runs the OnEndRound script.
     */
    reentryRoundStarted?: boolean;
  }){
    duelLog(this.owner, 'round:end', {
      engaged: this.engaged,
      master: this.master,
      slave: duelWho(this.duelPartner),
      reentry: !!options?.skipQueueAttackActions,
    });
    const shouldAutoPause = (
      !options?.skipQueueAttackActions &&
      !!this.action &&
      this.owner === GameState.PartyManager.getCurrentPlayer() &&
      !this.owner.isDead()
    );
    const normalEnd = options?.reentryRoundStarted !== undefined
      ? !!options.reentryRoundStarted
      : !options?.skipQueueAttackActions;
    const scriptedRound = !!this.resultsCalculated;
    this.roundStarted = false;
    const combatData = this.owner.combatData;
    combatData.lastForcePowerUsed = undefined;
    const previousRound = combatData.lastRound;
    // A round is an attack unless a power or item was used in it.
    const lastRound: LastRound = { ...previousRound, action: 3 };
    if(this.castPowerId !== undefined){
      lastRound.action = 4;
      lastRound.forcePower = this.castPowerId;
    }
    this.castPowerId = undefined;

    if(this.action){
      if(
        this.action.actionType == CombatActionType.ATTACK ||
        this.action.actionType == CombatActionType.ATTACK_USE_FEAT
      ){
        combatData.lastAttackResult = this.action.attackResult;
        if(this.action.feat && !(this.owner as Creature).equipment?.RIGHTHAND?.isRangedWeapon?.()){
          lastRound.feat = this.action.feat.id;
        }
      }else if(this.action.actionType == CombatActionType.CAST_SPELL){
        combatData.lastAttemptedSpellTarget = this.action.target;
        if(this.action.spell){
          combatData.lastForcePowerUsed = this.action.spell;
        }
      }else if(this.action.actionType == CombatActionType.ITEM_CAST_SPELL){
        combatData.lastAttemptedSpellTarget = this.action.target;
        if(this.action.spell){
          combatData.lastForcePowerUsed = this.action.spell;
        }
      }
    }

    this.forgetVanishedTargets();

    // Master ends → release duel slave
    this.releaseDuelSlave();

    this.roundPaused = false;
    this.roundPausedBy = undefined;
    this.pauseTimer = 0;
    this.bleedTimer = 0;
    this.actionsBegun = 0;
    this.infinitePause = false;
    this.extraTaken = false;
    this.attackID = 0;
    this.overlapAmount = 0;
    this.parryIndex = 0;
    this.roundLength = CombatRound.ROUND_LENGTH;
    this.weaponSucks = false;
    this.spellCastRound = false;
    this.deflectArrow = true;
    this.action = undefined;
    this.timer = 0;
    this.engaged = false;
    this.master = false;
    this.masterID = undefined;
    this.duelPartner = undefined;
    for(let i = 0; i < 5; i++){
      this.attackList[i]?.reset?.();
    }
    // OnEndRound runs only for a normal end of a non-scripted round, never for
    // the player-controlled character, and not while a move is at the head of
    // the action queue.
    const ownerDead = !!this.owner.isDead?.();
    const controlled = this.owner === GameState.PartyManager.getCurrentPlayer() || isRemotelyPlayed(this.owner);
    const headAction = (this.owner as any).actionQueue?.[0];
    const moving = headAction?.type === ActionType.ActionMoveToPoint;
    const runEndRoundScript = normalEnd && !scriptedRound && !controlled && !ownerDead && !moving;
    this.owner.onCombatRoundEnd(runEndRoundScript);

    // Only now does the round count as the last one: the script that just ran
    // was still told about the round before it. If it left combat there is
    // nothing to remember.
    if(combatData.lastRound === previousRound){
      const lastTarget = combatData.lastAttackTarget;
      lastRound.target = lastTarget?.isDead?.() ? undefined : lastTarget;
      combatData.lastRound = lastRound;
    }

    // Body Fuel at end combat round: temporary FP = max FP
    if(isCreature(this.owner) && this.owner.bodyFuel){
      this.owner.temporaryForce = this.owner.getMaxFP();
    }

    // Drop scheduled physical attacks whose target is already dead/invalid so
    // end combat round can QueueAttackActions (sticky-target clear).
    this.pruneDeadAttackActions();

    // If the round's attack target died, force a nearest-enemy retarget.
    // A living target keeps focus.
    let forceNearest = false;
    const sticky = this.attackTarget;
    if(sticky){
      const stickyDead = typeof (sticky as Creature).isDead === 'function'
        ? !!(sticky as Creature).isDead()
        : false;
      if(stickyDead){
        this.attackTarget = undefined;
        forceNearest = true;
      }
    }

    // end combat round auto-pause fires before QueueAttackActions.
    if(shouldAutoPause){
      GameState.AutoPauseManager.SignalAutoPauseEvent(AutoPauseState.CombatRoundEnd);
    }

    // end combat round → QueueAttackActions for controlled PC.
    // QueueAttackActions itself keeps a non-empty schedule when sticky lives.
    // After Disengage the round ends without picking a new target, and a
    // scripted round leaves the player to the script.
    const disengaged = this.disengaged;
    this.disengaged = false;
    if(
      !options?.skipQueueAttackActions &&
      !disengaged &&
      !scriptedRound &&
      isCreature(this.owner)
    ){
      const creature = this.owner as Creature;
      if(
        (GameState.PartyManager.getCurrentPlayer() === creature || isRemotelyPlayed(creature)) &&
        !creature.isDead()
      ){
        queueAttackActions(creature, { forceNearest, fallen: forceNearest ? sticky : undefined });
      }
    }
  }

  /** Someone who left the game alive is no target any more. */
  forgetVanishedTargets(){
    const gone = (target: GameObject | undefined) =>
      !!target && (target.destroyed || !!(target as Creature).serverDestroyed);
    if(gone(this.attackTarget)) this.attackTarget = undefined;
    const data = this.owner.combatData;
    if(gone(data.lastAttemptedAttackTarget)) data.lastAttemptedAttackTarget = undefined;
    if(gone(data.lastAttackTarget)) data.lastAttackTarget = undefined;
    if(gone(data.lastAttemptedSpellTarget)) data.lastAttemptedSpellTarget = undefined;
    if(gone(data.lastSpellTarget)) data.lastSpellTarget = undefined;
  }

  /**
   * Remove ATTACK / ATTACK_USE_FEAT sched entries whose target is dead or missing.
   * Prevents a backlog of dead-target swings from blocking QueueAttackActions.
   */
  pruneDeadAttackActions(){
    if(!this.scheduledActionList.length) return;
    this.scheduledActionList = CombatRound.filterLiveAttackActions(this.scheduledActionList);
  }

    /**
   * Reset the combat round
   */
  reset(){
    //
  }

  /**
   * Update the combat round
   * @param delta - The delta time to update the round for
   */
  update(delta: number = 0){
    const deltaMs = delta * 1000;
    // A blow on its way lands even when the round is over or was cut short.
    this.processPendingDamage(deltaMs);

    // A pause also runs down outside a started round: an equip/unequip
    // dispatched between rounds pauses the round, and if the pause never
    // expired the creature would stay in combat with its queue blocked.
    if(!this.roundStarted && !this.roundPaused) return;

    if(this.roundPaused){
      // Whoever the round waits on is gone: end it. That is the duel's leader,
      // or the target of a round fought outside a duel. The tick that uses up
      // the pause doesn't look.
      if(
        (this.roundStarted || this.engaged) &&
        !this.master &&
        (this.infinitePause || this.pauseTimer > deltaMs) &&
        this.isDuelMasterMissing()
      ){
        this.flushPendingDamage();
        this.endCombatRound();
        return;
      }

      const pauseTimerBefore = this.pauseTimer;
      this.pauseTimer -= deltaMs;
      if(this.pauseTimer < 0) this.pauseTimer = 0;
      if(this.pauseTimer <= 0 && !this.infinitePause){
        this.flushPendingDamage();
        // UpdateCombatRoundTimer — the expired pause resets the
        // combat animations (both duel partners when master) and the round keeps
        // running until the timer reaches roundLength. Only a dead target
        // ends the round early.
        const overshoot = Math.max(0, deltaMs - pauseTimerBefore);
        this.resetCombatAnimations(overshoot);
        if(this.master && this.duelPartner?.combatRound){
          this.duelPartner.combatRound.resetCombatAnimations(overshoot);
        }
        const target = this.attackTarget || this.dodgeTarget || this.action?.target;
        const targetInvalid = shouldEndRoundOnPauseExpiry({
          hasTarget: !!target,
          targetDead: !!target?.isDead?.() || (isCreature(target) && !!target.getDeadTemp?.()),
        });
        duelLog(this.owner, 'round:pause-expired', {
          overshoot,
          target: duelWho(target),
          targetInvalid,
          master: this.master,
        });
        if(targetInvalid){
          this.endCombatRound();
        }
      }
    }else if(this.roundStarted){
      this.timer += deltaMs;
      // A power still being cast keeps its round going. A timer below zero
      // means the round's last action used up more than was left of it.
      const casting = this.spellCastRound
        && this.owner?.actionQueue?.[0]?.type === ActionType.ActionCastSpell;
      if(this.timer < 0 || (this.timer >= this.roundLength && !casting)){
        this.flushPendingDamage();
        this.endCombatRound();
      }
    }
  }

  /**
   * The object that sets this round's pace no longer exists.
   */
  isDuelMasterMissing(): boolean {
    if(!this.masterID){
      return true;
    }
    const id = this.masterID.id;
    if(!id || id === GameObjectConstant.OBJECT_INVALID){
      return true;
    }
    return !lookupCombatObjectById(id);
  }

  /**
   * Advance pending damage timers and apply hits that are ready.
   * At muzzle time (remaining delay ≤ reaxnDelay) spawn bolt + ShotSound.
   */
  processPendingDamage(deltaMs: number = 0){
    for(let i = 0; i < this.currentAttack; i++){
      const attack = this.attackList[i];
      if(!attack || attack.damageApplied || attack.damageApplyDelay < 0) continue;

      const after = attack.damageApplyDelay - deltaMs;
      if(
        attack.rangedAttack &&
        !attack.projectileSpawned &&
        after <= (attack.reaxnDelay || 0)
      ){
        this.launchBolt(attack, after);
      }

      attack.damageApplyDelay = after;
      if(attack.damageApplyDelay <= 0){
        this.signalAttackResult(attack);
      }
    }

    this.processPendingGroundImpacts(deltaMs);
    this.processPendingDischargeVisuals(deltaMs);
  }

  /**
   * Spawn discharge-only bolts (Shots without AttackList rolls).
   */
  processPendingDischargeVisuals(deltaMs: number = 0){
    if(!this.pendingDischargeVisuals.length) return;
    for(let i = this.pendingDischargeVisuals.length - 1; i >= 0; i--){
      const shot = this.pendingDischargeVisuals[i];
      shot.muzzleRemainingMs -= deltaMs;
      if(shot.muzzleRemainingMs > 0) continue;
      this.spawnDischargeVisualProjectile(shot);
      this.pendingDischargeVisuals.splice(i, 1);
    }
  }

  spawnDischargeVisualProjectile(shot: PendingDischargeVisual){
    const fake = new CombatAttackData();
    fake.rangedAttack = true;
    fake.attackWeapon = shot.attackWeapon as any;
    fake.weaponAttackType = shot.weaponAttackType;
    fake.reaxnDelay = shot.travelMs;
    fake.rangedTargetX = shot.rangedTargetX;
    fake.rangedTargetY = shot.rangedTargetY;
    fake.rangedTargetZ = shot.rangedTargetZ;
    fake.reactObject = shot.reactObject;
    fake.attackResult = shot.attackResult;
    fake.projectileVariant = shot.projectileVariant;
    this.launchBolt(fake);
    const stopped = shot.attackResult === AttackResult.PARRIED ||
      shot.attackResult === AttackResult.DEFLECTED ||
      shot.attackResult === AttackResult.REFLECTED;
    if(!stopped){
      this.pendingGroundImpacts.push({
        remainingMs: shot.travelMs,
        position: new Vector3(shot.rangedTargetX, shot.rangedTargetY, shot.rangedTargetZ),
      });
    }
  }

  /** Bolts fired for show strike the ground once they have flown there. */
  private processPendingGroundImpacts(deltaMs: number = 0){
    for(let i = this.pendingGroundImpacts.length - 1; i >= 0; i--){
      const impact = this.pendingGroundImpacts[i];
      impact.remainingMs -= deltaMs;
      if(impact.remainingMs > 0) continue;
      this.pendingGroundImpacts.splice(i, 1);
      spawnGroundMark(impact.position, this.owner?.context);
    }
  }

  /**
   * Fire an attack's bolt. One that will be parried or reflected first gets the
   * place it flies on to, picked as the defender's own missed shot at the shooter.
   * @param flightMs how long until it lands
   */
  launchBolt(attack: CombatAttackData, flightMs: number = 0){
    this.reportAttack(attack, flightMs);
    const shooter = this.owner as Creature;
    const defender = attack.reactObject;
    if(
      defender &&
      (attack.attackResult === AttackResult.PARRIED || attack.attackResult === AttackResult.REFLECTED)
    ){
      const end = CombatRound.getProjectileMissLocation(defender, shooter, attack.attackResult);
      attack.rangedTargetX = end.x;
      attack.rangedTargetY = end.y;
      attack.rangedTargetZ = end.z;
      attack.deflectedTravelMs = CombatRound.getProjectileTravelDelayMs(defender.position, end);
    }
    spawnCombatProjectile(shooter, attack);
    attack.projectileSpawned = true;
  }

  /**
   * Apply any remaining deferred hits before the round ends.
   */
  flushPendingDamage(){
    for(let i = 0; i < this.currentAttack; i++){
      const attack = this.attackList[i];
      if(!attack || attack.damageApplied || attack.damageApplyDelay < 0) continue;
      if(attack.rangedAttack && !attack.projectileSpawned){
        this.launchBolt(attack);
      }
      this.signalAttackResult(attack);
    }

    while(this.pendingDischargeVisuals.length){
      this.spawnDischargeVisualProjectile(this.pendingDischargeVisuals.pop()!);
    }
  }

  /** Remember what an attack was made with: the weapon, claw or bite, or the gloves of a bare hand. */
  private noteWeaponUsed(attack: CombatAttackData){
    const owner = this.owner as Creature;
    owner.combatData.lastWeaponUsed = attack.attackWeapon ?? owner.equipment?.ARMS;
  }

  /**
   * Apply one attack's damage and floating-text feedback.
   */
  signalAttackResult(attack: CombatAttackData){
    if(!attack || attack.damageApplied) return;
    attack.damageApplyDelay = -1;

    const owner = this.owner as Creature;
    this.reportAttack(attack);
    this.noteWeaponUsed(attack);
    if(attack.reactObject?.combatData) attack.reactObject.combatData.lastAttacker = owner;
    const scripted = !!this.resultsCalculated;
    // ResolveOnHitVisuals — skipped on resultsCalculated (ResolveDamage scripted)
    if(!scripted){
      CombatRound.resolveOnHitVisuals(attack, owner);
    }
    playHitSparks(attack, owner);
    playHitFlinch(attack);

    // Melee damage — floaty only for player attacker
    const showFloaty = CombatRound.shouldShowCombatFloaty(owner);

    const tlkFloaty = (strRef: number) =>
      GameState.TLKManager.GetStringById(strRef)?.getDisplayText?.() ||
      GameState.TLKManager.GetStringById(strRef)?.Value ||
      '';

    if(
      attack.attackResult == AttackResult.HIT_SUCCESSFUL ||
      attack.attackResult == AttackResult.CRITICAL_HIT ||
      attack.attackResult == AttackResult.AUTOMATIC_HIT
    ){
      attack.applyDamageEffectToCreature(
        owner,
        attack.reactObject as Creature,
        { scriptedResults: scripted }
      );
    }else if(
      (attack.attackResult == AttackResult.MISS || attack.attackResult == AttackResult.REFLECTED) &&
      attack.reactObject
    ){
      if(showFloaty){
        TextSprite3D.CreateOnObject(attack.reactObject, tlkFloaty(AttackSummaryStrRef.MISS) || 'Miss', TextSprite3DType.NEUTRAL, 1500);
      }
      attack.damageApplied = true;
    }else if(attack.attackResult == AttackResult.PARRIED && attack.reactObject){
      // attack_result 8 floaty uses Deflected! (0xa5ab)
      if(showFloaty){
        TextSprite3D.CreateOnObject(attack.reactObject, tlkFloaty(AttackSummaryStrRef.DEFLECTED) || 'Deflected!', TextSprite3DType.NEUTRAL, 1500);
      }
      attack.damageApplied = true;
    }else if(attack.attackResult == AttackResult.DEFLECTED && attack.reactObject){
      // attack_result 9 floaty uses Returned! (0xa5b5)
      if(showFloaty){
        TextSprite3D.CreateOnObject(attack.reactObject, tlkFloaty(AttackSummaryStrRef.RETURNED) || 'Returned!', TextSprite3DType.NEUTRAL, 1500);
      }
      if(!scripted) this.applyReturnedDamage(attack);
      attack.damageApplied = true;
    }else{
      attack.damageApplied = true;
    }
  }

  /**
   * Whether a cast is under way in this round. Powers and items still waiting
   * in the queue are separate orders and do not count.
   */
  getSpellActionPending(): boolean {
    return this.spellCastRound;
  }

  /**
   * A returned bolt hurts whoever fired it. It lands once it has flown back,
   * which takes as long as the flight to the defender did.
   */
  applyReturnedDamage(attack: CombatAttackData){
    const shooter = this.owner as Creature;
    const effect = attack.createReturnedDamageEffect(shooter, attack.reactObject as Creature);
    if(!effect || !GameState.module) return;

    const future = GameState.module.timeManager.getFutureTimeFromSeconds(
      Math.max(0, attack.reaxnDelay || 0) / 1000
    );
    const event = new GameState.GameEventFactory.EventApplyEffect();
    event.setEffect(effect);
    event.setCaller(shooter);
    event.setObject(shooter);
    event.setDay(future.pauseDay);
    event.setTime(future.pauseTime);
    GameState.module.addEvent(event);
  }

  /**
   * SetSpellCastRound
   * marks this round as a spell cast and stores the spell id on the creature.
   */
  setSpellCastRound(spellId: number = -1, _metaFlag: number = 0){
    this.spellCastRound = true;
    this.castPowerId = spellId;
  }

  /**
   * Clear the cast this round has just finished or failed. Orders queued after
   * it stay, so the next one starts when the round ends.
   */
  removeSpellAction(){
    this.spellCastRound = false;
    const cur = this.action?.actionType;
    if(cur === CombatActionType.CAST_SPELL || cur === CombatActionType.ITEM_CAST_SPELL){
      this.action = undefined;
    }
  }

  /**
   * RemoveSpellActionFromRound.
   */
  removeSpellActionFromRound(){
    this.removeSpellAction();
  }

  /**
   * CheckActionLengthAtTime
   * whether the target's round can absorb a reaction of `actionLengthMs`.
   */
  checkActionLengthAtTime(
    pausedBy: GameObject | undefined,
    actionLengthMs: number,
    delayMs: number = 0
  ): boolean {
    if(
      this.roundPaused &&
      this.roundPausedBy &&
      pausedBy &&
      this.roundPausedBy !== pausedBy &&
      (this.timer + delayMs) < (this.pauseTimer + this.timer)
    ){
      return false;
    }
    if(this.roundStarted){
      const remaining =
        ((this.roundLength - this.overlapAmount) - this.timer) - delayMs + 1000;
      return actionLengthMs <= remaining;
    }
    return true;
  }

  /**
   * Take the length of an action out of the round. The round is paused while
   * the action plays, so only what is left runs afterwards. An action that
   * does not fit uses the round up: it ends as soon as the pause is over.
   * @param stretch - Make room for the action first (equipping does)
   */
  decrementRoundLength(amountMs: number, stretch: boolean = false){
    if(!this.roundStarted || !(amountMs > 0)) return;
    const over = amountMs - this.roundLength;
    if(over > 0){
      if(over <= 1000 - this.overlapAmount){
        this.roundLength = amountMs + 1;
      }else if(stretch){
        this.roundLength = amountMs;
      }
    }
    const left = this.roundLength - amountMs;
    const scale = (time: number) => Math.trunc((time / this.roundLength) * left);
    for(const action of this.scheduledActionList){
      action.actionTimer = this.roundLength < 1 ? 0 : scale(action.actionTimer);
    }
    this.timer = this.roundLength === 0 ? left : scale(this.timer);
    this.roundLength = Math.max(0, left);
  }

  /**
   * Pause the round for the given pause owner and pause timer.
   * SetRoundPaused + SetPauseTimer — infinitePause holds slave until master ends.
   */
  pauseRound(pauseOwner: GameObject, pauseTimer: number = 0, infinitePause: boolean = false){
    duelLog(this.owner, 'round:pause', {
      by: duelWho(pauseOwner),
      timer: pauseTimer,
      infinite: !!infinitePause,
    });
    this.roundPaused = true;
    this.roundPausedBy = pauseOwner;
    this.infinitePause = !!infinitePause;
    if(this.infinitePause){
      this.pauseTimer = pauseTimer;
    }else if(pauseTimer === 0){
      this.pauseTimer = 0;
    }else if(this.pauseTimer > 0){
      this.pauseTimer += pauseTimer;
    }else{
      this.pauseTimer = pauseTimer;
    }
  }

  /**
   * Unpause the round for the given pause owner
   * @param pauseOwner - The pause owner to unpause the round for
   */
  unpauseRound(pauseOwner: GameObject){
    if(this.roundPausedBy == pauseOwner) this.clearPause();
  }

  /** End a pause no matter who asked for it, an open-ended one included. */
  clearPause(){
    if(!this.roundPaused) return;
    this.roundPaused = false;
    this.roundPausedBy = undefined;
    this.infinitePause = false;
    this.pauseTimer = 0;
  }

  /**
   * ResetCombatAnimations
   * clear the pause, carry the overshoot into the round timer, and drop the
   * owner into combat READY for the remainder of the round (cinematic duel
   * stance). Scripted rounds (resultsCalculated) keep their posed animation.
   */
  resetCombatAnimations(overshootMs: number = 0){
    this.roundPaused = false;
    this.roundPausedBy = undefined;
    this.infinitePause = false;
    this.pauseTimer = 0;
    this.timer += Math.max(0, overshootMs);

    const owner = this.owner as Creature;
    const animIndex = owner?.animationState?.index;
    const scriptedDead = !owner?.isDead?.() && (
      animIndex === ModuleCreatureAnimState.DEAD ||
      animIndex === ModuleCreatureAnimState.DEAD1 ||
      animIndex === ModuleCreatureAnimState.DEAD_PRONE ||
      animIndex === ModuleCreatureAnimState.DIE ||
      animIndex === ModuleCreatureAnimState.DIE1
    );
    const ready = typeof owner?.setAnimationState === 'function' && shouldSnapCombatReady({
      dead: !!owner.isDead?.(),
      debilitated: !!owner.isDebilitated?.(),
      resultsCalculated: this.resultsCalculated,
      scriptedDead,
    });
    if(ready){
      owner.setAnimationState(ModuleCreatureAnimState.READY);
    }
    duelLog(this.owner, 'round:reset-anims', {
      overshoot: Math.max(0, overshootMs),
      ready,
      timer: this.timer,
      roundLength: this.roundLength,
    });
  }

  /**
   * Add an action to the scheduled action list
   * @param action - The action to add
   */
  addAction(action: CombatRoundAction){
    // AddAction — reject when count > 3 (max 4).
    if(this.scheduledActionList.length > 3){
      return;
    }
    action.owner = this.owner;
    this.scheduledActionList.push(action);
  }

  /**
   * AddEquipAction
   * queue ITEM_EQUIP at list head (deferred while casting / combat busy).
   */
  addEquipAction(item: Item, slot: number, instant: boolean = false){
    if(!item) return;
    this.decrementRoundLength(1500, true);
    const action = new CombatRoundActionClass(this.owner);
    action.actionType = CombatActionType.ITEM_EQUIP;
    action.actionTimer = 0;
    action.animationTime = 1500;
    action.item = item;
    action.inventorySlot = slot | 0;
    action.iconResRef = 'i_equip';
    action.equipInstant = !!instant;
    this.scheduledActionList.unshift(action);
  }

  /**
   * AddUnequipAction.
   */
  addUnequipAction(item: Item, instant: boolean = false){
    if(!item) return;
    this.decrementRoundLength(1500, true);
    const action = new CombatRoundActionClass(this.owner);
    action.actionType = CombatActionType.ITEM_UNEQUIP;
    action.actionTimer = 0;
    action.animationTime = 1500;
    action.item = item;
    action.target = item;
    action.iconResRef = 'i_unequip';
    action.equipInstant = !!instant;
    this.scheduledActionList.unshift(action);
  }

  /** TSL: change over to the other weapon set once the orders before it are done. */
  addSwitchWeaponsAction(){
    const action = new CombatRoundActionClass(this.owner);
    action.actionType = CombatActionType.SWITCH_WEAPONS;
    action.actionTimer = 0;
    action.animationTime = 1000;
    action.iconResRef = 'i_equip';
    this.addAction(action);
  }

  /**
   * GetActionPending
   * head scheduled action's timer has elapsed.
   */
  getActionPending(): boolean {
    const head = this.scheduledActionList[0];
    if(!head) return false;
    return (head.actionTimer || 0) <= (this.timer || 0);
  }

  /**
   * ProcessPendingCombatActions
   * promote deferred ITEM_EQUIP / ITEM_UNEQUIP onto the creature action queue
   * (called after CastSpell fail/complete).
   */
  processPendingCombatActions(){
    if(!this.getActionPending()) return;
    const owner = this.owner as Creature;
    if(!owner?.actionQueue) return;

    for(let i = this.scheduledActionList.length - 1; i >= 0; i--){
      const ca = this.scheduledActionList[i];
      if(!ca) continue;

      if(ca.actionType === CombatActionType.ITEM_EQUIP){
        const item = ca.item || (
          isItem(ca.target)
            ? ca.target as Item
            : undefined
        );
        if(item){
          const equipAction = new GameState.ActionFactory.ActionEquipItem();
          equipAction.setParameter(0, ActionParameterType.DWORD, item);
          equipAction.setParameter(1, ActionParameterType.INT, ca.inventorySlot | 0);
          equipAction.setParameter(2, ActionParameterType.INT, ca.equipInstant ? 1 : 0);
          owner.actionQueue.addFront(equipAction);
        }
        this.scheduledActionList.splice(i, 1);
      }else if(ca.actionType === CombatActionType.ITEM_UNEQUIP){
        const item = ca.item || (
          isItem(ca.target)
            ? ca.target as Item
            : undefined
        );
        if(item){
          const unequipAction = new GameState.ActionFactory.ActionUnequipItem();
          unequipAction.setParameter(0, ActionParameterType.DWORD, item);
          unequipAction.setParameter(1, ActionParameterType.DWORD, GameObjectConstant.OBJECT_INVALID);
          unequipAction.setParameter(2, ActionParameterType.INT, ca.equipInstant ? 1 : 0);
          owner.actionQueue.addFront(unequipAction);
        }
        this.scheduledActionList.splice(i, 1);
      }
    }
  }

  /**
   * ClearAllAttacks
   * reset AttackList[5] swing data. Does **not** clear the scheduled action list.
   * A blow already on its way still lands.
   */
  clearAllAttacks(){
    for(let i = 0; i < this.attackList.length; i++){
      const attack = this.attackList[i];
      if(attack && attack.damageApplyDelay >= 0 && !attack.damageApplied) continue;
      attack?.reset?.();
    }
  }

  /**
   * Clear the last scheduled combat-round action.
   * RemoveLastAction (RemoveTail).
   * @returns True if an action was removed
   */
  removeLastAction(): boolean {
    if(!this.scheduledActionList.length){
      return false;
    }
    this.scheduledActionList.pop();
    return true;
  }

  /**
   * Clear all scheduled combat-round actions (and the current action).
   * RemoveAllActions.
   */
  clearActions(){
    this.action = undefined;
    this.scheduledActionList = [];
  }

  /**
   * Clear the action for the given combat action
   * @param action - The action to clear
   * @returns True if the action was cleared, false otherwise
   */
  clearAction(action: CombatRoundAction){
    let index = this.scheduledActionList.indexOf(action);
    if(index >= 0){
      this.scheduledActionList.splice( index, 1 );
      return true;
    }
    return false;
  }

  /**
   * Clear the actions by target
   * @param target - The target to clear the actions for
   */
  clearActionsByTarget(target: GameObject){
    let index = this.scheduledActionList.length;
    while(index--){
      const action = this.scheduledActionList[index];
      if(action && action.target == target){
        this.scheduledActionList.splice(index, 1);
      }
    }
  }

  /**
   * Point the queued plain attacks at a new target. Feat attacks, powers, items
   * and scripted moves keep the target they were given.
   * @returns False when there is no target
   */
  setAttackTarget(target: GameObject): boolean {
    if(!target) return false;
    for(const action of this.scheduledActionList){
      if(action?.actionType === CombatActionType.ATTACK && action.retargettable === 1){
        action.target = target;
      }
    }
    return true;
  }

  /**
   * ResolveAttack entry — melee vs ranged by main-hand weapon.
   * Fills AttackList slots (JS flattens sub_attacks into attackList[5]).
   * @param creature - The creature to calculate the attack damage for
   * @param combatAction - The combat action to calculate the attack damage for
   */
  calculateAttackDamage(creature: Creature, combatAction: CombatRoundAction){
    this.resolveAttack(creature, combatAction);
  }

  /**
   * ResolveAttack 
   */
  resolveAttack(creature: Creature, combatAction: CombatRoundAction){
    if(!combatAction || combatAction.resolved)
      return;

    creature.weaponPowered(true);

    combatAction.resolved = true;
    // ResolveAttack — ActivityManager(4) clears stealth/dialog soft modes
    creature.activityManager?.(4);
    // ResolveAttack — GetAttackTarget = attackee
    if(combatAction.target){
      creature.combatData.lastAttackTarget = combatAction.target;
    }
    // GetLastAttackType / GetLastAttackMode writers
    creature.combatData.lastAttackType = combatAction.feat?.id ?? combatAction.featId ?? 0;
    if(creature.combatData.lastAttackType < 0){
      creature.combatData.lastAttackType = 0;
    }
    creature.combatData.lastAttackMode = creature.combatMode | 0;
    const hasAssuredHit = creature.hasEffect(GameEffectType.EffectAssuredHit);
    this.currentAttack = 0;
    this.offHandTaken = false;
    this.pendingDischargeVisuals.length = 0;

    // ResolveAttack — always branch melee/ranged.
    // resultsCalculated only short-circuits roll/damage dice inside those paths.
    if(!combatAction.resultsCalculated){
      combatAction.attackResult = (hasAssuredHit) ? AttackResult.AUTOMATIC_HIT : AttackResult.MISS;
      combatAction.attackDamage = 0;
    }

    // Every creature, clawed or not, takes the round's attack count; a ranged
    // weapon in hand is fired even by creatures that also carry claws.
    if(creature){
      const mainWeapon = creature.equipment.RIGHTHAND;
      if(mainWeapon?.isRangedWeapon?.()){
        this.resolveRangedAttack(creature, combatAction);
      }else{
        this.resolveMeleeAttack(creature, combatAction);
      }
    }

    if(combatAction.target){
      combatAction.target.combatData.lastAttacker = creature;
      if(this.currentAttack > 0) this.noteWeaponUsed(this.attackList[0]);
      creature.combatData.lastAttackResult = combatAction.attackResult;
      combatAction.target.onAttacked(combatAction.actionType);
    }

    if(!combatAction.resultsCalculated){
      const damage = this.attackList.slice(0, this.currentAttack)
        .filter((attack) => HITS.includes(attack.attackResult))
        .reduce((sum, attack) => sum + attack.getTotalDamage(), 0);
      countFuryKill(creature, combatAction.target, damage);
    }

    this.calculateRoundAnimations(creature, combatAction);

    // Each swing lands at its own time in the table, and never before the one
    // in front of it.
    const animation = combatAction.swAnimation?.nameLower ? combatAction.swAnimation : this.action?.swAnimation;
    let landed = 0;
    for(let i = 0; i < this.currentAttack; i++){
      const attack = this.attackList[i];
      if(!attack) continue;
      // Ranged resolveRangedAttack already set discharge + travel delays
      if(attack.damageApplyDelay >= 0) continue;
      landed = Math.max(landed, CombatRound.getSwingImpactMs(animation, i));
      attack.damageApplyDelay = landed;
    }
  }

  /** When a swing of an attack animation hits, in milliseconds from its start. */
  static getSwingImpactMs(animation: SWAnimation | undefined, swing: number): number {
    // Two rows can share a name (g0a1); the table lists one of them.
    const row = animation?.combatAnimation ?? GameState.SWRuleSet.combatAnimations?.find(
      (entry) => !!animation?.nameLower &&
        GameState.SWRuleSet.animationIdMap.get(entry.animationId)?.nameLower === animation.nameLower
    );
    return Math.max(0, row?.getImpactTime(swing) ?? 0);
  }

  /**
   * ResolveMeleeAttack — loop GetTotalAttacks, SetOffHandAttack by index.
   */
  /**
   * True when the creature fights with its natural weapons: nothing in either
   * hand, and at least one claw or bite equipped.
   */
  static usesCreatureWeapons(creature: Creature): boolean {
    const eq = creature?.equipment;
    if(!eq || eq.RIGHTHAND || eq.LEFTHAND) return false;
    return !!(eq.CLAW1 || eq.CLAW2 || eq.CLAW3);
  }

  resolveMeleeAttack(creature: Creature, combatAction: CombatRoundAction){
    const maxSlots = this.attackList.length;
    const onHand = Math.max(0, this.onHandAttacks || 0);
    const offHand = Math.max(0, this.offHandAttacks || 0);
    const total = Math.min(maxSlots, onHand + offHand);
    const mainWeapon = creature.equipment.RIGHTHAND;
    const offWeapon = creature.equipment.LEFTHAND;
    const clawed = CombatRound.usesCreatureWeapons(creature);

    for(let swing = 0; swing < total && this.currentAttack < maxSlots; swing++){
      const isOffHand = swing >= onHand;
      this.offHandTaken = isOffHand;

      let weapon = mainWeapon;
      let slot = ModuleCreatureArmorSlot.RIGHTHAND;
      if(clawed){
        // Empty hands: every swing of the round is made with the first claw
        // (unarmed when that slot is empty), never one swing per claw.
        weapon = creature.equipment.CLAW1;
        slot = ModuleCreatureArmorSlot.CLAW1;
      }else if(isOffHand){
        if(
          offWeapon &&
          offWeapon.getWeaponType() != WeaponType.INVALID &&
          offWeapon.getWeaponWield() != WeaponWield.INVALID
        ){
          weapon = offWeapon;
          slot = ModuleCreatureArmorSlot.LEFTHAND;
        }else if(mainWeapon?.getWeaponWield() == WeaponWield.TWO_HANDED_SWORD){
          weapon = mainWeapon;
          slot = ModuleCreatureArmorSlot.RIGHTHAND;
        }else{
          continue;
        }
      }

      this.calculateWeaponAttack(creature, weapon, slot, combatAction);
    }
  }

  /**
   * ResolveRangedAttack
   * weapondischarge.2da Shots/Hits + random attack-shot assignment + travel delay.
   * Every discharge shot fires a bolt; only randomly assigned shots get AttackList rolls.
   */
  resolveRangedAttack(creature: Creature, combatAction: CombatRoundAction){
    const maxSlots = this.attackList.length;
    const onHand = Math.max(0, this.onHandAttacks || 0);
    const offHand = Math.max(0, this.offHandAttacks || 0);
    const totalAttacks = Math.min(maxSlots, onHand + offHand);
    const mainWeapon = creature.equipment.RIGHTHAND;
    const offWeapon = creature.equipment.LEFTHAND;

    this.attackGroup = (this.attackGroup + 1) & 0xff;
    this.pendingDischargeVisuals.length = 0;

    // ResolveRangedAttack: when resultsCalculated, GetWeaponDischargeShots uses
    // the designer animations.2da row; otherwise GetClientRangedAnimation.
    let animName: string;
    if(combatAction.resultsCalculated){
      combatAction.calculateAttackAnimation();
      animName = combatAction.animationName || '';
    }else{
      const attackKey = creature.getCombatAnimationAttackType() || 'b';
      const weaponWield = creature.getCombatAnimationWeaponType() || 5;
      let attackType = 1;
      if(combatAction.feat){
        const fid = combatAction.feat.id;
        if(fid === CombatFeatType.RAPID_SHOT || fid === CombatFeatType.IMPROVED_RAPID_SHOT || fid === CombatFeatType.MASTER_RAPID_SHOT){
          attackType = 2;
        }else if(fid === CombatFeatType.SNIPER_SHOT || fid === CombatFeatType.IMPROVED_SNIPER_SHOT || fid === CombatFeatType.MASTER_SNIPER_SHOT){
          attackType = 3;
        }else if(fid === CombatFeatType.POWER_BLAST || fid === CombatFeatType.IMPROVED_POWER_BLAST || fid === CombatFeatType.MASTER_POWER_BLAST){
          attackType = 4;
        }
      }
      animName = rangedAttackClipName(attackKey, weaponWield, attackType);
      combatAction.animationName = animName;
    }

    const discharge = CombatRound.getWeaponDischargeInfo(creature, animName);
    const shots = discharge?.shots ?? totalAttacks;
    const attackShotIndices = CombatRound.pickAttackShotIndices(shots, totalAttacks);
    const attackShotSet = new Set(attackShotIndices);
    const projectileVariant = CombatRound.getProjectileVariant(combatAction);

    let attackRollIndex = 0;
    for(let shot = 0; shot < shots; shot++){
      const dischargeHand = CombatRound.getWeaponDischargeHand(discharge?.switchMask ?? '', shot);
      const isOffHand = attackShotSet.has(shot)
        ? (attackRollIndex >= onHand)
        : (dischargeHand !== 0 && !!offWeapon);
      const weapon = isOffHand && offWeapon ? offWeapon : mainWeapon;
      const slot = isOffHand && offWeapon
        ? ModuleCreatureArmorSlot.LEFTHAND
        : ModuleCreatureArmorSlot.RIGHTHAND;
      const muzzleMs = discharge?.shotTimes[shot] ?? (shot * 200);
      const weaponAttackType = dischargeHand !== 0 ? 2 : (slot === ModuleCreatureArmorSlot.LEFTHAND ? 2 : 1);

      if(!attackShotSet.has(shot)){
        // : discharge-only → ResolveRangedMiss + sub_attack (no AttackList roll)
        if(this.pendingDischargeVisuals.length >= 16) continue;
        const attackResult = this.turnMissedBolt(
          creature,
          combatAction.target,
          dischargeHand !== 0 ? offWeapon : mainWeapon
        ) ?? AttackResult.MISS;
        const impactPos = attackResult === AttackResult.MISS
          ? CombatRound.getProjectileMissLocation(creature, combatAction.target, attackResult)
          : getProjectileImpactPosition(combatAction.target);
        const travelMs = CombatRound.getProjectileTravelDelayMs(creature.position, impactPos);
        this.pendingDischargeVisuals.push({
          muzzleRemainingMs: muzzleMs,
          travelMs,
          weaponAttackType,
          attackWeapon: weapon,
          rangedTargetX: impactPos.x,
          rangedTargetY: impactPos.y,
          rangedTargetZ: impactPos.z,
          reactObject: combatAction.target,
          attackResult,
          projectileVariant,
        });
        continue;
      }

      if(this.currentAttack >= maxSlots){
        attackRollIndex++;
        continue;
      }

      this.offHandTaken = isOffHand;
      const slotBefore = this.currentAttack;
      this.dischargeWeapon = dischargeHand !== 0 ? offWeapon : mainWeapon;
      this.calculateWeaponAttack(creature, weapon, slot, combatAction);
      this.dischargeWeapon = undefined;
      const attack = this.attackList[slotBefore];
      if(!attack){
        attackRollIndex++;
        continue;
      }

      attack.attackGroup = this.attackGroup;
      attack.rangedAttack = true;
      attack.weaponAttackType = weaponAttackType;
      attack.projectileVariant = projectileVariant;

      const hit =
        attack.attackResult === AttackResult.HIT_SUCCESSFUL ||
        attack.attackResult === AttackResult.CRITICAL_HIT ||
        attack.attackResult === AttackResult.AUTOMATIC_HIT ||
        attack.attackResult === AttackResult.DEFLECTED ||
        attack.attackResult === AttackResult.PARRIED ||
        attack.attackResult === AttackResult.REFLECTED;

      let impactPos: Vector3;
      if(hit){
        // ResolveRangedHit — impact node or body z+1.25 (projectile)
        impactPos = getProjectileImpactPosition(combatAction.target);
        attack.rangedTargetX = impactPos.x;
        attack.rangedTargetY = impactPos.y;
        attack.rangedTargetZ = impactPos.z;
      }else{
        impactPos = CombatRound.getProjectileMissLocation(creature, combatAction.target, attack.attackResult);
        attack.rangedTargetX = impactPos.x;
        attack.rangedTargetY = impactPos.y;
        attack.rangedTargetZ = impactPos.z;
      }

      const travelMs = CombatRound.getProjectileTravelDelayMs(creature.position, impactPos);
      attack.reaxnDelay = travelMs;
      attack.damageApplyDelay = muzzleMs + travelMs;

      attackRollIndex++;
    }

    // Fallback if discharge table missing / no shots assigned
    if(this.currentAttack === 0){
      for(let swing = 0; swing < totalAttacks && this.currentAttack < maxSlots; swing++){
        const isOffHand = swing >= onHand;
        this.offHandTaken = isOffHand;
        const weapon = isOffHand && offWeapon ? offWeapon : mainWeapon;
        const slot = isOffHand && offWeapon
          ? ModuleCreatureArmorSlot.LEFTHAND
          : ModuleCreatureArmorSlot.RIGHTHAND;
        this.calculateWeaponAttack(creature, weapon, slot, combatAction);
      }
    }
  }

  /**
   * K1 only: a melee hit on a helpless creature below level 5 that isn't in
   * the party always lands and kills.
   */
  shouldCoupDeGrace(target: Creature, rangedAttack: boolean): boolean {
    if(!target || rangedAttack || GameState.GameKey === GameEngineType.TSL) return false;
    if(GameState.PartyManager?.party?.indexOf(target) >= 0) return false;
    if(target.getTotalClassLevel() >= 5) return false;
    return !!target.isDebilitated?.();
  }

  /**
   * Roll a natural d20.
   */
  rollD20(): number {
    return Dice.roll(1, DiceType.d20);
  }

  /**
   * Ability modifier for attack rolls. Ranged uses DEX; melee uses STR unless
   * TSL Finesse feats allow the better of STR/DEX. The melee feat covers
   * lightsabers too, but never bare hands. Dexterity is no help to the helpless.
   */
  getAttackAbilityModifier(creature: Creature, weapon: Item | undefined): number {
    const strMod = CombatRound.GetMod(creature.getSTR());
    let dexMod = CombatRound.GetMod(creature.getDEX());
    const isTSL = GameState.GameKey == GameEngineType.TSL;
    if(creature.isDebilitated?.()){
      dexMod = Math.min(dexMod, 0);
    }
    if(weapon?.isRangedWeapon()){
      return dexMod;
    }
    const lightsaber = !!weapon && (weapon.baseItemId == 8 || weapon.baseItemId == 9 || weapon.baseItemId == 10);
    if(!isTSL){
      // K1: lightsabers always use the better of STR and DEX.
      return lightsaber ? Math.max(strMod, dexMod) : strMod;
    }
    const wield = weapon?.getWeaponWield();
    const finesse =
      (lightsaber && creature.getHasFeat(CombatFeatType.FINESSE_LIGHTSABERS)) ||
      (
        (wield === WeaponWield.STUN_BATON || wield === WeaponWield.ONE_HANDED_SWORD || wield === WeaponWield.TWO_HANDED_SWORD) &&
        creature.getHasFeat(CombatFeatType.FINESSE_MELEE_WEAPONS)
      );
    return finesse ? Math.max(strMod, dexMod) : strMod;
  }

  /**
   * Full to-hit modifier vs target.
   * @param offHandSwing - true for the off-hand swing of a dual-wield / double-weapon round
   * @param parts - filled with what the modifier is made of, for the log
   */
  getAttackModifierVersus(
    creature: Creature,
    weapon: Item | undefined,
    weaponSlot: ModuleCreatureArmorSlot,
    combatAction: CombatRoundAction,
    offHandSwing: boolean = weaponSlot == ModuleCreatureArmorSlot.LEFTHAND,
    parts: LogPart[] = []
  ): number {
    const isTSL = GameState.GameKey == GameEngineType.TSL;
    const ranged = !!weapon?.isRangedWeapon();
    const target = isCreature(combatAction.target) ? combatAction.target as Creature : undefined;

    const base = creature.getBaseAttackBonus();
    const twoWeapons = this.calculateTwoWeaponModifier(creature, offHandSwing);
    const smallOffHand = !offHandSwing && this.hasLightOffHand(creature) ? 2 : 0;
    const featModifier = combatAction.feat?.getAttackModifier(weapon) || 0;
    const duelingFeat = this.getDuelingFeat(creature);
    const dueling: LogPart = [AttackPart.FEAT, this.getFeatText(duelingFeat), this.getDuelingAttackBonus(creature)];
    let closeRange = 0;
    let onRanged = 0;
    let targeting: LogPart | undefined;

    if(ranged && combatAction.target?.position){
      const distSq = creature.position.distanceToSquared(combatAction.target.position);
      if(distSq <= 25){
        if(!isTSL){
          // Point-blank shots get +10.
          closeRange = 10;
        }else{
          if(creature.getHasFeat(CombatFeatType.CLOSE_COMBAT)) closeRange += 1;
          if(creature.getHasFeat(CombatFeatType.IMPROVED_CLOSE_COMBAT)) closeRange += 1;
        }
      }
    }

    // Melee, bare hands included, vs a target holding a ranged weapon
    if(!ranged && target){
      const targetWeapon = target.equipment?.RIGHTHAND;
      if(targetWeapon?.isRangedWeapon()){
        if(!isTSL){
          onRanged = 10;
        }else{
          let bonus = 6;
          if(target.getHasFeat(CombatFeatType.CLOSE_COMBAT)) bonus -= 2;
          if(target.getHasFeat(CombatFeatType.IMPROVED_CLOSE_COMBAT)) bonus -= 2;
          onRanged = bonus;
        }
      }
    }

    const targetingFeat = ranged ? getTargetingFeat(creature) : undefined;
    if(targetingFeat !== undefined){
      targeting = [AttackPart.FEAT, this.getFeatText(targetingFeat), targetingFeat - CombatFeatType.TARGETING_1 + 1];
    }

    // EffectAttackIncrease / EffectAttackDecrease, and the TSL lightsaber forms
    let effects = getAttackEffectBonus(creature, {
      attackType: CombatRound.getWeaponAttackType(weapon, weaponSlot),
      versus: target,
    });
    if(isTSL && this.isWieldingLightsaber(creature)){
      effects += this.getLightsaberFormAttackBonus(creature, target);
    }

    const crush = getCrushOppositionBonus(target);
    const inspire = getInspireFollowersBonus(creature);
    const close: LogPart = [AttackPart.CLOSE_RANGE, closeRange];
    const melee: LogPart = [AttackPart.MELEE_ON_RANGED, onRanged];
    const dualStrike: LogPart = [AttackPart.DUAL_STRIKE_TSL, getDualStrikeBonus(creature, combatAction.target)];
    const all: LogPart[] = [
      [AttackPart.BASE, base],
      [AttackPart.TWO_WEAPONS, twoWeapons - smallOffHand],
      [AttackPart.SMALL_OFF_HAND, smallOffHand],
      [AttackPart.FEAT, this.getFeatText(combatAction.feat?.id), featModifier],
      ...(targeting ? [targeting] : []),
      ...(isTSL ? [close, melee, dueling, dualStrike] : [dueling, close, melee]),
      [
        this.attacksWithDexterity(creature, weapon) ? AttackPart.DEXTERITY : AttackPart.STRENGTH,
        this.getAttackAbilityModifier(creature, weapon),
      ],
      [AttackPart.WEAPON_FOCUS, weapon?.getAttackBonus() || 0],
      [AttackPart.FEAT, this.getPowerText(crush.power), crush.amount],
      [AttackPart.FEAT, this.getPowerText(inspire.power), inspire.amount],
      [AttackPart.EFFECTS, effects],
      [AttackPart.PLAYER_CHARISMA_TSL, getPlayerCharismaBonus(creature)],
    ];
    parts.push(...all);
    return all.reduce((sum, part) => sum + Number(part[part.length - 1]), 0);
  }

  /** Whether the ability behind the swing is Dexterity, as getAttackAbilityModifier picks it. */
  private attacksWithDexterity(creature: Creature, weapon: Item | undefined): boolean {
    if(weapon?.isRangedWeapon()) return true;
    return this.getAttackAbilityModifier(creature, weapon) !== CombatRound.GetMod(creature.getSTR());
  }

  /** Name of a power, for the log. */
  private getPowerText(id: number): string {
    const name = id ? GameState.SWRuleSet?.spells?.[id]?.name : undefined;
    return typeof name === 'number' && name >= 0 ? tlkText(name) : '';
  }

  /** Name of a feat, for the log. */
  private getFeatText(id: number | undefined): string {
    const name = id === undefined ? undefined : GameState.SWRuleSet?.feats?.[id]?.name;
    return typeof name === 'number' && name >= 0 ? tlkText(name) : '';
  }

  /**
   * Dueling feats: one-handed sword or blaster pistol with nothing in the
   * off hand (TSL also counts fighting unarmed).
   */
  getDuelingAttackBonus(creature: Creature): number {
    switch(this.getDuelingFeat(creature)){
      case CombatFeatType.MASTER_DUELING: return 3;
      case CombatFeatType.ADVANCED_DUELING: return 2;
      case CombatFeatType.DUELING: return 1;
    }
    return 0;
  }

  /** Best dueling feat that counts with what the creature holds. */
  private getDuelingFeat(creature: Creature): CombatFeatType | undefined {
    const right = creature.equipment?.RIGHTHAND;
    const left = creature.equipment?.LEFTHAND;
    if(left) return undefined;
    let qualifies = false;
    if(right){
      const wield = right.getWeaponWield();
      qualifies = wield == WeaponWield.ONE_HANDED_SWORD || wield == WeaponWield.BLASTER_PISTOL;
    }else{
      qualifies = GameState.GameKey == GameEngineType.TSL;
    }
    if(!qualifies) return undefined;
    return [CombatFeatType.MASTER_DUELING, CombatFeatType.ADVANCED_DUELING, CombatFeatType.DUELING]
      .find((feat) => creature.getHasFeat(feat));
  }

  /** TSL lightsaber form to-hit bonuses (caller checks a lightsaber is equipped). */
  getLightsaberFormAttackBonus(creature: Creature, target?: Creature): number {
    switch(creature.getCurrentForm()){
      case LightsaberForm.SHII_CHO: return 1;
      case LightsaberForm.MAKASHI: return target && this.isWieldingLightsaber(target) ? 3 : 0;
      case LightsaberForm.SHIEN: return 2;
      case LightsaberForm.NIMAN: return 1;
    }
    return 0;
  }

  /**
   * Minimum natural d20 that threatens a critical.
   * Threat width = base (+Keen) + Critical Strike / Sniper extras.
   * Bare hands and claws take the width of the gloves worn, or 1 without any.
   * Gloves have none in the shipped tables, so a gloved fist never threatens.
   */
  getCriticalThreatRoll(
    weapon: Item | undefined = undefined,
    feat?: TalentFeat,
    attacker?: Creature
  ): number {
    const { CLAW1, CLAW2, CLAW3, ARMS } = attacker?.equipment ?? {};
    const inHand = weapon && weapon !== CLAW1 && weapon !== CLAW2 && weapon !== CLAW3 ? weapon : undefined;
    const source = inHand ?? ARMS;
    const baseThreat = source ? source.baseItem?.criticalThreat ?? 0 : 1;
    let width = baseThreat;
    if(source?.hasKeen?.()){
      width += baseThreat;
    }

    const featId = feat?.id;
    if(
      featId == CombatFeatType.CRITICAL_STRIKE ||
      featId == CombatFeatType.SNIPER_SHOT
    ){
      width += baseThreat;
    }else if(
      featId == CombatFeatType.IMPROVED_CRITICAL_STRIKE ||
      featId == CombatFeatType.IMPROVED_SNIPER_SHOT
    ){
      width += baseThreat * 2;
    }else if(
      featId == CombatFeatType.MASTER_CRITICAL_STRIKE ||
      featId == CombatFeatType.MASTER_SNIPER_SHOT
    ){
      width += baseThreat * 3;
    }

    const required = 21 - width;
    if(GameState.GameKey == GameEngineType.TSL && attacker && this.isWieldingLightsaber(attacker)){
      const form = attacker.getCurrentForm();
      if(form == LightsaberForm.SORESU && required < 20) return required + 1;
      if(form == LightsaberForm.ATARU && required > 1) return required - 1;
    }
    return required;
  }

  /**
   * Whether a natural d20 threatens a critical.
   */
  isCriticalThreat(
    naturalRoll: number,
    weapon: Item | undefined = undefined,
    feat?: TalentFeat,
    attacker?: Creature
  ): boolean {
    return naturalRoll >= this.getCriticalThreatRoll(weapon, feat, attacker);
  }

  /**
   * Critical hit damage multiplier.
   * TSL: Power Attack family +1; Shien form +1 while lightsaber equipped.
   */
  getCriticalHitMultiplier(
    weapon: Item | undefined,
    feat?: TalentFeat,
    attacker?: Creature
  ): number {
    let mult = weapon?.baseItem?.criticalHitMultiplier || 2;

    if(GameState.GameKey == GameEngineType.TSL){
      const featId = feat?.id;
      if(
        featId == CombatFeatType.IMPROVED_POWER_ATTACK ||
        featId == CombatFeatType.IMPROVED_POWER_BLAST ||
        featId == CombatFeatType.POWER_ATTACK ||
        featId == CombatFeatType.POWER_BLAST ||
        featId == CombatFeatType.MASTER_POWER_ATTACK ||
        featId == CombatFeatType.MASTER_POWER_BLAST
      ){
        mult += 1;
      }
      if(
        attacker &&
        this.isWieldingLightsaber(attacker) &&
        attacker.getCurrentForm() == LightsaberForm.SHIEN
      ){
        mult += 1;
      }
    }

    return mult;
  }

  /** @deprecated Prefer isCriticalThreat(naturalRoll, weapon, feat). */
  isCritical(attackRoll: number, weapon: Item | undefined = undefined): boolean {
    return this.isCriticalThreat(attackRoll, weapon);
  }

  /**
   * Check if the creature is dual-wielding (CalculateOffHandAttacks dual path).
   */
  isDualWielding(creature: Creature): boolean {
    const rightHand = creature.equipment.RIGHTHAND;
    const leftHand = creature.equipment.LEFTHAND;
    if(!rightHand || !leftHand) return false;
    if(leftHand.getWeaponType() == WeaponType.INVALID) return false;
    if(leftHand.getWeaponWield() == WeaponWield.INVALID) return false;
    const creatureSize = this.getCreatureSize(creature);
    const mhSize = (rightHand.getBaseItem()?.weaponSize as number) || 0;
    return mhSize <= creatureSize;
  }

  /**
   * The item that counts as the off-hand weapon for two-weapon penalties:
   * the left-hand item, or a double weapon in the right hand.
   */
  getTwoWeaponOffItem(creature: Creature): Item | undefined {
    const left = creature.equipment?.LEFTHAND;
    if(left) return left;
    const right = creature.equipment?.RIGHTHAND;
    if(right && right.getWeaponWield() == WeaponWield.TWO_HANDED_SWORD) return right;
    return undefined;
  }

  /**
   * Two-weapon fighting to-hit modifier.
   * @param offHandSwing - true when resolving the off-hand swing
   */
  calculateTwoWeaponModifier(creature: Creature, offHandSwing: boolean): number {
    if(!creature || creature.isSimpleCreature()) return 0;
    const offItem = this.getTwoWeaponOffItem(creature);
    if(!offItem) return 0;
    const isTSL = GameState.GameKey == GameEngineType.TSL;

    if(offHandSwing){
      let modifier = -10;
      if(creature.getHasFeat(CombatFeatType.TWO_WEAPON_MASTERY)){
        modifier += 8;
      }else if(creature.getHasFeat(CombatFeatType.TWO_WEAPON_ADVANCED)){
        modifier += 6;
      }else if(creature.getHasFeat(CombatFeatType.TWO_WEAPON_FIGHTING)){
        modifier += 4;
      }
      if(isTSL && creature.getHasFeat(CombatFeatType.SUPER_WEAPON_FOCUS_2_WEAPON_III)){
        modifier += 1;
      }
      return modifier;
    }

    if(offItem.getWeaponType() == WeaponType.INVALID) return 0;
    let modifier = this.hasLightOffHand(creature) ? -4 : -6;
    if(creature.getHasFeat(CombatFeatType.TWO_WEAPON_MASTERY)){
      modifier += 4;
    }else if(creature.getHasFeat(CombatFeatType.TWO_WEAPON_ADVANCED)){
      modifier += 2;
    }
    if(isTSL){
      if(
        creature.getHasFeat(CombatFeatType.SUPER_WEAPON_FOCUS_2_WEAPON_III) ||
        creature.getHasFeat(CombatFeatType.SUPER_WEAPON_FOCUS_2_WEAPON_II)
      ){
        modifier += 2;
      }else if(creature.getHasFeat(CombatFeatType.SUPER_WEAPON_FOCUS_2_WEAPON_I)){
        modifier += 1;
      }
    }
    return modifier;
  }

  /** A small off-hand weapon, or a double weapon, makes the main hand's penalty 2 less. */
  private hasLightOffHand(creature: Creature): boolean {
    if(!creature || creature.isSimpleCreature()) return false;
    const offItem = this.getTwoWeaponOffItem(creature);
    if(!offItem || offItem.getWeaponType() == WeaponType.INVALID) return false;
    if(offItem.getWeaponWield() == WeaponWield.TWO_HANDED_SWORD) return true;
    return ((offItem.getBaseItem()?.weaponSize as number) || 0) - this.getCreatureSize(creature) == -1;
  }

  /**
   * @deprecated Use calculateTwoWeaponModifier
   */
  calculateTwoWeaponPenalty(creature: Creature, offHandSwing: boolean){
    return Math.max(0, -this.calculateTwoWeaponModifier(creature, offHandSwing));
  }

  /** Lightsaber forms count only with a lightsaber in the main hand. */
  isWieldingLightsaber(creature: Creature): boolean {
    return !!creature.equipment?.RIGHTHAND?.isLightsaber();
  }

  isLightsaberEquipped(creature: Creature): boolean {
    const right = creature.equipment?.RIGHTHAND;
    const left = creature.equipment?.LEFTHAND;
    return !!(right?.isLightsaber() || left?.isLightsaber());
  }

  /**
   * Whether two creatures are oriented toward each other (facing-dot ≤ 0).
   */
  areFacingEachOther(attacker: Creature, target: Creature): boolean {
    const aFace = attacker.getFacingVector?.() || new Vector3(0, 1, 0);
    const tFace = target.getFacingVector?.() || new Vector3(0, 1, 0);
    return aFace.dot(tFace) <= 0;
  }

  /**
   * Whether a ranged attack can be parried/deflected.
   * Requires Jedi Defense + lightsaber (or TSL Force Deflection/Redirection),
   * and the defender facing the attacker. outCanDeflect distinguishes return-fire
   * deflects from parry-only results.
   */
  isProjectileParryable(
    attacker: Creature,
    target: Creature,
    rangedAttack: boolean,
    outCanDeflect?: { value: boolean },
    shield?: { weapon: Item | undefined, row: number },
    weapon: Item | undefined = shield?.weapon
  ): boolean {
    if(!rangedAttack || !target) return false;
    if(target.isDead?.()) return false;
    if(outCanDeflect) outCanDeflect.value = true;

    const isTSL = GameState.GameKey == GameEngineType.TSL;
    const helpless = isTSL
      ? isUnableToDeflect(target)
      : !!target.isDebilitated?.() || !!target.getDeadTemp?.();
    // TSL's Force Redirection still guards a Jedi whose lightsaber is in the air.
    const throwing = !!target.hasEffect?.(GameEffectType.EffectLightSaberThrow) &&
      !(isTSL && target.getHasSpell(SPELL_FORCE_REDIRECTION));
    // In TSL the training only works against blaster fire.
    const stoppable = !isTSL || !!((weapon?.getDamageFlags?.() ?? 0) & BLASTER_DAMAGE_FLAG);

    const hasJediDefense =
      target.getHasFeat(CombatFeatType.JEDI_DEFENSE) ||
      target.getHasFeat(CombatFeatType.ADVANCED_JEDI_DEFENSE) ||
      target.getHasFeat(CombatFeatType.MASTER_JEDI_DEFENSE);

    if(hasJediDefense && !helpless){
      if(
        !throwing &&
        stoppable &&
        this.isLightsaberEquipped(target) &&
        this.areFacingEachOther(attacker, target)
      ){
        return true;
      }
      // In K1 the training replaces the shield check; TSL goes on to it.
      if(!isTSL) return false;
    }

    if(shield){
      const row = getActiveForceShield(target);
      if(row){
        shield.row = row;
        if(isShieldStoppedAmmunition(shield.weapon)) return true;
      }
    }

    // TSL: Force Deflection / Redirection known spell path
    if(isTSL && !helpless && !throwing){
      const hasDeflection = target.getHasSpell(SPELL_FORCE_DEFLECTION);
      const hasRedirection = target.getHasSpell(SPELL_FORCE_REDIRECTION);
      if(
        (hasDeflection || hasRedirection) &&
        this.areFacingEachOther(attacker, target)
      ){
        // Force Deflection alone can parry but not return fire (deflect)
        if(outCanDeflect && hasDeflection && !hasRedirection){
          outCanDeflect.value = false;
        }
        return true;
      }
    }

    return false;
  }

  /**
   * A bolt that missed can still be stopped: by a defender who parries bolts, or
   * by an energy shield. Undefined when it simply flies past.
   */
  turnMissedBolt(
    attacker: Creature,
    target: GameObject,
    weapon: Item | undefined
  ): AttackResult | undefined {
    if(!isCreature(target)) return undefined;
    const shield = { weapon, row: 0 };
    if(!this.isProjectileParryable(attacker, target as Creature, true, undefined, shield)) return undefined;
    return shield.row ? AttackResult.REFLECTED : AttackResult.PARRIED;
  }

  /** 1 for the Power Blast feats, which have their own bolt and sounds, else 0. */
  static getProjectileVariant(combatAction: CombatRoundAction): number {
    const feat = combatAction?.feat?.id;
    return (
      feat === CombatFeatType.POWER_BLAST ||
      feat === CombatFeatType.IMPROVED_POWER_BLAST ||
      feat === CombatFeatType.MASTER_POWER_BLAST
    ) ? 1 : 0;
  }

  /** Apply {@link turnMissedBolt} to a rolled shot that missed. */
  private turnMissedAttack(attacker: Creature, attack: CombatAttackData, combatAction: CombatRoundAction){
    if(!attack.rangedAttack) return;
    if(attack.attackResult < AttackResult.MISS || attack.attackResult > AttackResult.ATTACK_FAILED) return;
    const result = this.turnMissedBolt(attacker, combatAction.target, this.dischargeWeapon ?? attack.attackWeapon as Item);
    if(result === undefined) return;
    attack.attackResult = result;
    combatAction.attackResult = result;
  }

  /**
   * TSL lightsaber form deflection modifiers for the defender.
   */
  getLightsaberFormDeflectionBonus(creature: Creature): number {
    if(!this.isWieldingLightsaber(creature)) return 0;
    switch(creature.getCurrentForm()){
      case LightsaberForm.MAKASHI: return -5;
      case LightsaberForm.SORESU: return 4;
      case LightsaberForm.ATARU: return -4;
      case LightsaberForm.SHIEN: return 2;
      case LightsaberForm.NIMAN: return 1;
      default: return 0;
    }
  }

  /**
   * TSL Precise Shot I–V on the attacker reduce the defender's opposed roll.
   */
  getPreciseShotDeflectionPenalty(attacker: Creature): number {
    if(attacker.getHasFeat(CombatFeatType.PRECISE_SHOT_V)) return 10;
    if(attacker.getHasFeat(CombatFeatType.PRECISE_SHOT_IV)) return 8;
    if(attacker.getHasFeat(CombatFeatType.PRECISE_SHOT_III)) return 6;
    if(attacker.getHasFeat(CombatFeatType.PRECISE_SHOT_II)) return 4;
    if(attacker.getHasFeat(CombatFeatType.PRECISE_SHOT_I)) return 2;
    return 0;
  }

  /**
   * TSL DEFLECT feat (Weapon Master): +(classLevel+1)/2 with a lightsaber in the main hand.
   */
  getWeaponMasterDeflectBonus(creature: Creature): number {
    if(!creature.getHasFeat(CombatFeatType.DEFLECT)) return 0;
    if(!this.isWieldingLightsaber(creature)) return 0;
    const level = creature.getClassLevel(CLASS_JEDI_WEAPONMASTER);
    if(level <= 0) return 0;
    return Math.floor((level + 1) / 2);
  }

  getBlasterDeflectionBonus(creature: Creature): number {
    let bonus = 0;
    for(let i = 0; i < creature.effects.length; i++){
      const effect = creature.effects[i];
      if(
        effect.type == GameEffectType.EffectBlasterDeflectionIncrease ||
        effect.type == GameEffectType.EffectBlasterDeflectionDecrease
      ){
        const amount = effect.getInt(1) || effect.getInt(0) || 0;
        if(effect.type == GameEffectType.EffectBlasterDeflectionIncrease){
          bonus += amount;
        }else{
          bonus -= amount;
        }
      }
    }
    return bonus;
  }

  /**
   * Opposed deflect/parry check vs ranged attacks.
   * Returns true if the attack was stopped (result written to attack/combatAction).
   */
  resolveDefensiveEffects(
    attacker: Creature,
    target: Creature,
    attack: CombatAttackData,
    combatAction: CombatRoundAction,
    attackTotal: number,
    wouldHit: boolean
  ): boolean {
    if(!isCreature(target)) return false;

    const canDeflect = { value: true };
    if(!this.isProjectileParryable(attacker, target, attack.rangedAttack, canDeflect, undefined, attack.attackWeapon)){
      return false;
    }

    // Assured Deflection skips the opposed roll
    if(target.hasEffect(GameEffectType.EffectAssuredDeflection)){
      const assured = target.getEffect(GameEffectType.EffectAssuredDeflection);
      const returnDamage = assured?.getInt(0) ? true : false;
      combatAction.attackResult = returnDamage ? AttackResult.DEFLECTED : AttackResult.PARRIED;
      attack.attackResult = combatAction.attackResult;
      attack.attackDeflected = combatAction.attackResult;
      return true;
    }

    // Opposed roll: d20 + BAB + Jedi Defense (+3/+6) + deflection effects. No ability counts.
    const parts: LogPart[] = [[DeflectionPart.ROLL, this.rollD20()]];
    const addFeat = (feat: CombatFeatType, amount: number) => {
      parts.push([DeflectionPart.FEAT, this.getFeatText(feat), amount]);
    };
    if(target.getHasFeat(CombatFeatType.MASTER_JEDI_DEFENSE)){
      addFeat(CombatFeatType.MASTER_JEDI_DEFENSE, 6);
    }else if(target.getHasFeat(CombatFeatType.ADVANCED_JEDI_DEFENSE)){
      addFeat(CombatFeatType.ADVANCED_JEDI_DEFENSE, 3);
    }
    let otherBonus = this.getBlasterDeflectionBonus(target);
    if(GameState.GameKey == GameEngineType.TSL){
      if(target.getHasSpell(SPELL_FORCE_REDIRECTION)){
        const name = GameState.SWRuleSet?.spells?.[SPELL_FORCE_REDIRECTION]?.name;
        parts.push([DeflectionPart.FEAT, typeof name === 'number' && name >= 0 ? tlkText(name) : '', 3]);
      }
      addFeat(CombatFeatType.DEFLECT, this.getWeaponMasterDeflectBonus(target));
      const preciseShot = this.getPreciseShotDeflectionPenalty(attacker);
      addFeat(CombatFeatType.PRECISE_SHOT_I, -preciseShot);
      otherBonus += this.getLightsaberFormDeflectionBonus(target);
    }
    parts.push([DeflectionPart.BASE, target.getBaseAttackBonus()], [DeflectionPart.ITEMS, otherBonus]);
    const defenderRoll = parts.reduce((sum, part) => sum + Number(part[part.length - 1]), 0);
    if(attack.log) attack.log.deflection = { total: defenderRoll, parts };

    if(defenderRoll < attackTotal){
      return false;
    }

    // Beat the attack by 6+ to deflect (return fire); otherwise parry.
    // TSL Force Deflection alone cannot return fire.
    if(canDeflect.value && defenderRoll >= attackTotal + 6){
      combatAction.attackResult = AttackResult.DEFLECTED;
    }else{
      combatAction.attackResult = AttackResult.PARRIED;
    }
    attack.attackResult = combatAction.attackResult;
    attack.attackDeflected = combatAction.attackResult;
    return true;
  }

  /**
   * GetEffectImmunity.
   * Combat uses 30 (sneak) and 31 (critical hits).
   * @param versus - optional attacker for race / alignment filters on the effect
   */
  hasEffectImmunity(
    creature: Creature,
    immunityType: number,
    versus?: Creature
  ): boolean {
    if(!creature || immunityType < 0) return false;
    const raceCount = GameState.SWRuleSet?.racialTypeCount ?? 0;
    let versusRace = raceCount;
    let versusAlign = 0xffffffff;
    if(versus){
      versusRace = versus.getRace?.() ?? versus.race ?? raceCount;
      const ge = versus.getGoodEvil?.() ?? 50;
      // : <41 evil(3), >59 good(2), else neutral(1)
      versusAlign = ge < 41 ? 3 : (ge > 59 ? 2 : 1);
    }
    for(let i = 0; i < creature.effects.length; i++){
      const effect = creature.effects[i];
      if(effect.type != GameEffectType.EffectImmunity) continue;
      const type = effect.getInt(0);
      const race = effect.getInt(1);
      // Worn items leave this one unset: any alignment.
      const align = effect.getInt(2) || 0;
      if(type != 0 && type != immunityType) continue;
      if(race != raceCount && race != versusRace) continue;
      if(align != 0 && align != versusAlign) continue;
      return true;
    }
    return false;
  }

  /**
   * Resolve sneak-attack eligibility (flank / rear / ranged proximity).
   */
  resolveSneakAttack(attacker: Creature, target: Creature, attack: CombatAttackData): boolean {
    if(!target || !isCreature(target)) return false;

    let dice = 0;
    for(let i = CombatFeatType.SNEAK_ATTACK_10D6; i >= CombatFeatType.SNEAK_ATTACK_1D6; i--){
      if(attacker.getHasFeat(i)){
        dice = i - CombatFeatType.SNEAK_ATTACK_1D6 + 1;
        break;
      }
    }
    if(dice <= 0) return false;

    const dist = attacker.position.distanceTo(target.position);

    // Helpless targets, or targets that have not seen the attacker (melee,
    // or ranged within 10m), are sneak-attacked unless immune.
    const helpless = !!target.isDebilitated?.() || !!target.getDeadTemp?.();
    const unseen = !target.hasSeenObject?.(attacker) && (!attack.rangedAttack || dist <= 10);
    if(helpless || unseen){
      if(
        this.hasEffectImmunity(target, 30, attacker) ||
        this.hasEffectImmunity(target, 31, attacker)
      ){
        sendFeedbackToBoth(target, attacker, FEEDBACK_IMMUNE_SNEAK, [target]);
        return false;
      }
      attack.sneakAttack = true;
      return true;
    }

    // Otherwise only from outside the target's front cone.
    if(attack.rangedAttack && dist > 10) return false;
    const toAttacker = attacker.position.clone().sub(target.position);
    if(toAttacker.lengthSq() > 0){
      toAttacker.normalize();
      const targetFacing = target.getFacingVector?.() || new Vector3(0, 1, 0);
      if(toAttacker.dot(targetFacing) >= 0.707){
        return false;
      }
    }

    attack.sneakAttack = true;
    return true;
  }

  getMissChancePercent(creature: Creature): number {
    let percent = 0;
    for(let i = 0; i < creature.effects.length; i++){
      const effect = creature.effects[i];
      if(effect.type == GameEffectType.EffectMissChance){
        percent = Math.max(percent, effect.getInt(0) || 0);
      }
    }
    return Math.min(100, Math.max(0, percent));
  }

  getConcealmentPercent(creature: Creature): number {
    let percent = 0;
    for(let i = 0; i < creature.effects.length; i++){
      const effect = creature.effects[i];
      if(effect.type == GameEffectType.EffectConcealment){
        percent = Math.max(percent, effect.getInt(0) || 0);
      }
    }
    return Math.min(100, Math.max(0, percent));
  }

  /** WEAPON_ATTACK_TYPE of an attack, which decides whose weapon bonuses count for it. */
  static getWeaponAttackType(weapon: Item | undefined, weaponSlot: ModuleCreatureArmorSlot): number {
    if(!weapon) return 7;
    return getSlotAttackType(weaponSlot) || 1;
  }

  /**
   * Resolve a weapon attack roll and its damage.
   * @param swingIndex - ResolveMeleeAttack loop index (for impact timing / OH gate)
   */
  calculateWeaponAttack(
    creature: Creature,
    weapon: Item | undefined = undefined,
    weaponSlot: ModuleCreatureArmorSlot,
    combatAction: CombatRoundAction
  ) {
    const attack = this.attackList[this.currentAttack];
    if(!attack) return;
    attack.log = createAttackLog();
    attack.log.feat = combatAction.feat;
    attack.log.offHand = !!this.offHandTaken;
    duringAttack(attack.log, () => this.rollWeaponAttack(creature, weapon, weaponSlot, combatAction));
  }

  private rollWeaponAttack(
    creature: Creature,
    weapon: Item | undefined,
    weaponSlot: ModuleCreatureArmorSlot,
    combatAction: CombatRoundAction
  ) {
    const swingIndex = this.currentAttack;
    const attack = this.attackList[this.currentAttack];
    const log = attack.log;
    let isCritical = false;

    attack.reactObject = combatAction.target;
    attack.attackWeapon = weapon;
    attack.attackGroup = this.attackGroup;
    attack.attackType = Math.max(0, combatAction.featId || 0);
    attack.rangedAttack = !!(weapon?.isRangedWeapon());
    attack.sneakAttack = false;
    attack.coupDeGrace = false;
    attack.weaponAttackType = CombatRound.getWeaponAttackType(weapon, weaponSlot);
    attack.gloves = !weapon && !CombatRound.usesCreatureWeapons(creature)
      ? creature.equipment?.ARMS
      : undefined;

    // ResolveAttackRoll / ResolveDamage when resultsCalculated:
    // stamp the designer's result and damage; skip dice and on-hit.
    if(combatAction.resultsCalculated){
      attack.attackResult = combatAction.attackResult;
      if(
        attack.attackResult == AttackResult.HIT_SUCCESSFUL ||
        attack.attackResult == AttackResult.CRITICAL_HIT ||
        attack.attackResult == AttackResult.AUTOMATIC_HIT
      ){
        attack.setScriptedCutsceneDamage(combatAction.attackDamage);
      }
      this.turnMissedAttack(creature, attack, combatAction);
      this.currentAttack++;
      return;
    }

    const naturalRoll = this.rollD20();
    const attackMod = this.getAttackModifierVersus(creature, weapon, weaponSlot, combatAction, this.offHandTaken, log.attackParts);
    const attackTotal = naturalRoll + attackMod;
    const hasAssuredHit = creature.hasEffect(GameEffectType.EffectAssuredHit);

    const targetCreature = isCreature(combatAction.target)
      ? combatAction.target as Creature
      : undefined;
    // ResolveAttackRoll — AC only via GetArmorClassVersus on creatures; else 0
    const targetAC = targetCreature
      ? targetCreature.getArmorClassVersus(creature, false, attack.getWeaponDamageFlags(), log.defenseParts)
      : 0;

    attack.toHitTotal = attackTotal;
    attack.targetDefense = targetAC;
    log.roll = naturalRoll;
    log.modifier = attackMod;

    if(targetCreature){
      this.resolveSneakAttack(creature, targetCreature, attack);
      if(this.shouldCoupDeGrace(targetCreature, attack.rangedAttack)){
        attack.coupDeGrace = true;
      }
    }

    // Coup de grace → Automatic Hit (ResolveAttackRoll)
    if(attack.coupDeGrace){
      combatAction.attackResult = AttackResult.AUTOMATIC_HIT;
      attack.attackResult = AttackResult.AUTOMATIC_HIT;
      log.roll = 20;
      attack.toHitTotal = log.roll + attackMod;
      attack.calculateDamage(creature, false, combatAction.feat);
      this.mitigateAttack(creature, attack);
      this.queueOnHitEffects(creature, combatAction, attack, swingIndex);
      const death = new GameState.GameEffectFactory.EffectDeath();
      death.setDurationType(GameEffectDurationType.INSTANT);
      death.setCreator(creature);
      death.setInt(0, 0);
      death.setInt(1, 1);
      attack.pendingOnHitEffects.push(death);
      this.currentAttack++;
      return;
    }

    if(hasAssuredHit){
      combatAction.attackResult = AttackResult.AUTOMATIC_HIT;
      attack.attackResult = AttackResult.AUTOMATIC_HIT;
      attack.calculateDamage(creature, false, combatAction.feat);
    }else{
      const threatens = this.isCriticalThreat(naturalRoll, weapon, combatAction.feat, creature);
      const wouldHit = naturalRoll == 20 || attackTotal >= targetAC;

      if(
        targetCreature &&
        this.resolveDefensiveEffects(creature, targetCreature, attack, combatAction, attackTotal, wouldHit)
      ){
        // The defender takes nothing, but a returned bolt still carries its
        // damage back to the shooter.
        if(attack.attackResult === AttackResult.DEFLECTED){
          attack.calculateDamage(creature, false, combatAction.feat);
          attack.killingBlow = false;
        }
      }else if(naturalRoll == 1 || !wouldHit){
        combatAction.attackResult = AttackResult.MISS;
        attack.attackResult = AttackResult.MISS;
        log.natural1 = naturalRoll == 1;
      }else if(threatens){
        log.natural20 = naturalRoll == 20;
        let confirmRoll = this.rollD20();
        // TSL Juyo: +4 on critical confirmation while lightsaber equipped
        if(
          GameState.GameKey == GameEngineType.TSL &&
          this.isWieldingLightsaber(creature) &&
          creature.getCurrentForm() == LightsaberForm.JUYO
        ){
          confirmRoll += 4;
        }
        const confirmed = (confirmRoll + attackMod) >= targetAC;
        log.threat = {
          required: this.getCriticalThreatRoll(weapon, combatAction.feat, creature),
          total: confirmRoll + attackMod,
          confirmed,
        };
        attack.criticalThreat = confirmed ? 1 : 0;
        // Crit immunity converts a confirmed crit into a normal hit
        const immune = !!targetCreature && this.hasEffectImmunity(targetCreature, 31, creature);
        isCritical = confirmed && !immune;
        if(confirmed && immune){
          sendFeedbackToBoth(targetCreature, creature, FEEDBACK_IMMUNE_CRITICAL, [targetCreature]);
        }
        combatAction.attackResult = isCritical ? AttackResult.CRITICAL_HIT : AttackResult.HIT_SUCCESSFUL;
        attack.attackResult = combatAction.attackResult;
        attack.calculateDamage(creature, isCritical, combatAction.feat);
        if(isCritical && !combatAction.target?.plot) creature.playSoundSet?.(SSFType.CRITICAL_HIT);
        if(confirmed) log.damage.critMultiplier = this.getCriticalHitMultiplier(weapon, combatAction.feat, creature);
      }else{
        combatAction.attackResult = AttackResult.HIT_SUCCESSFUL;
        attack.attackResult = AttackResult.HIT_SUCCESSFUL;
        attack.calculateDamage(creature, false, combatAction.feat);
      }
    }

    this.turnMissedAttack(creature, attack, combatAction);
    this.mitigateAttack(creature, attack);
    this.queueOnHitEffects(creature, combatAction, attack, swingIndex);
    this.currentAttack++;
  }

  /**
   * Take the target's protections off a hit's damage. When nothing is left and
   * the weapon could never hurt this target, the attacker is told once a round.
   */
  private mitigateAttack(creature: Creature, attack: CombatAttackData){
    if(
      attack.attackResult !== AttackResult.HIT_SUCCESSFUL &&
      attack.attackResult !== AttackResult.CRITICAL_HIT &&
      attack.attackResult !== AttackResult.AUTOMATIC_HIT
    ){
      return;
    }
    const target = attack.reactObject;
    attack.mitigateFor(creature, target);
    if(!target || this.weaponSucks || attack.getTotalDamage() > 0) return;
    if(!target.plot){
      const { channels, dice, strength, specialization, bonus, misc } = attack.log?.damage ?? createAttackLog().damage;
      const elemental = channels.reduce((sum, value, i) => i >= DamageType.UNIVERSAL ? sum + value : sum, 0);
      const flags = attack.getWeaponDamageFlags();
      const counted = damageTypeFlagToChannel(flags) >= DamageType.UNIVERSAL ? dice : 0;
      const most = attack.getWeaponMaxDamage(creature) + elemental - counted + strength + specialization + bonus + misc;
      if(wouldHurt(target, most, flags, attack.getDamagePower(creature, target))) return;
    }
    sendFeedbackTo(creature, FEEDBACK_WEAPON_INEFFECTIVE);
    this.weaponSucks = true;
  }

  /**
   * ResolveMeleeSpecialAttack / ResolveRangedSpecialAttack
   * when the attack hits: queue what the weapon does on a hit and, on the first
   * swing, the Crit Strike / Sniper SETSTATE stun.
   * (AC penalties are applied earlier via TalentFeat.impactCaster.)
   */
  queueOnHitEffects(
    creature: Creature,
    combatAction: CombatRoundAction,
    attack: CombatAttackData,
    swingIndex: number
  ){
    if(!attack) return;
    const result = attack.attackResult;
    if(
      result !== AttackResult.HIT_SUCCESSFUL &&
      result !== AttackResult.CRITICAL_HIT &&
      result !== AttackResult.AUTOMATIC_HIT
    ){
      return;
    }
    if(isCreature(combatAction?.target)){
      attack.pendingOnHitEffects.push(
        ...createWeaponOnHitEffects(creature, combatAction.target, attack.attackWeapon ?? attack.gloves)
      );
    }
    if(swingIndex !== 0) return;
    const onHit = combatAction?.feat?.impactTarget?.(creature, combatAction.target);
    let state = 0;
    if(onHit){
      attack.pendingOnHitEffects.push(onHit);
      state = onHit.getInt(0) | 0;
    }
    if(isCreature(combatAction?.target)){
      const feats = createWeaponFeatEffects(creature, combatAction.target, {
        result,
        attackType: attack.weaponAttackType,
        wield: attack.attackWeapon?.getWeaponWield?.() ?? 0,
        ranged: attack.rangedAttack,
        featId: combatAction.feat?.id ?? 0,
        stateApplied: !!state,
      });
      attack.pendingOnHitEffects.push(...feats.effects);
      state = feats.state ?? state;
    }
    if(state){
      attack.setStateType = state;
      if(attack.log) attack.log.state = { type: state, result: StateResult.APPLIED };
    }
  }

  /**
   * Calculate the round animations for the given creature and combat action.
   * ResolveMeleeAnimations / ResolveRangedAnimations
   * engaged duels sync target reaction when CheckActionLengthAtTime.
   * Ranged dodge requires the *target* round engaged (not merely the shooter),
   * so a melee PC closing distance does not dodge-slide mid-sprint.
   */
  calculateRoundAnimations(creature: Creature, combatAction: CombatRoundAction){
    if(!combatAction) return;

    const attackKey = creature.getCombatAnimationAttackType();
    const weaponWield = creature.getCombatAnimationWeaponType();

    // Engaged melee choreography uses c*aN attack set (duel anims).
    // Do NOT gate on predicted killingBlow — only checks actual death
    // (GetDeadTemp) later in ResolveMeleeAnimations, so hits/crits still duel.
    // Fights with a beast (MODELTYPE S/L) use claw / creature-fight clips
    // on both sides instead of the c*aN duel set.
    const creatureCombatAnim = (!combatAction.resultsCalculated && !combatAction.animationName && attackKey != 'b')
      ? resolveCreatureCombatMeleeAnimation(creature, combatAction.target, {
        dueling: this.engaged,
        weaponDigit: weaponWield,
        hasFeat: !!(combatAction.feat || combatAction.featId > 0),
        hasAnimation: (name) => !!creature.getModelAnimationByName?.(name),
      })
      : undefined;
    // An engaged round only swaps to the duel set when both sides wield
    // choreographed melee weapons (no stun baton, no blaster); otherwise the
    // reactions still sync but each side swings its normal attack.
    const dueling = this.engaged && resolveChoreographedState(creature, combatAction.target);

    // Prefer anim name already chosen by resolveRangedAttack (feat-aware + discharge
    // row), or GetClientMeleeAnimation via calculateAttackAnimation for cutscene
    // rows / live melee feats. A plain swing is picked anew each time.
    if(
      combatAction.resultsCalculated ||
      (!creatureCombatAnim && (combatAction.feat || combatAction.featId > 0) && !combatAction.animationName)
    ){
      combatAction.calculateAttackAnimation(dueling);
    }
    if(creatureCombatAnim){
      this.action.animationName = creatureCombatAnim;
    }else if(combatAction.animationName){
      this.action.animationName = combatAction.animationName;
    }else{
      this.action.animationName = combatAction.pickAttackAnimationName(creature, dueling);
    }
    this.action.swAnimation = OdysseyModelAnimation.GetAnimation2DA(this.action.animationName);
    if(combatAction.resultsCalculated && combatAction.swAnimation){
      this.action.swAnimation = combatAction.swAnimation;
    }

    const animLength = Math.max(
      1,
      combatAction.animationTime || 1500
    );

    // Stamp AttackList[0] reaction metadata (GetAttack(current))
    const primary = this.attackList[0];
    if(primary){
      primary.animationLength = animLength;
    }
    this.decrementRoundLength(animLength);

    const isRanged = !!(
      primary?.rangedAttack ||
      creature.equipment?.RIGHTHAND?.isRangedWeapon?.()
    );

    const attackAnim = this.engaged && combatAction.animation === ModuleCreatureAnimState.ATTACK_DUELING
      ? ModuleCreatureAnimState.ATTACK_DUELING
      : ModuleCreatureAnimState.ATTACK;

    if(creature){
      duelLog(creature, 'anim:attack', {
        name: this.action.animationName,
        hasClip: !!(combatAction.swAnimation || this.action.swAnimation),
        length: animLength,
        result: AttackResult[combatAction.attackResult] ?? combatAction.attackResult,
        engaged: this.engaged,
        ranged: isRanged,
        dueling: attackAnim === ModuleCreatureAnimState.ATTACK_DUELING,
        cutscene: !!combatAction.resultsCalculated,
      });
      creature.playTwoDAAnimation( combatAction.swAnimation || this.action.swAnimation );
      playSpecialAttackVisual(creature, combatAction.feat?.id ?? combatAction.featId, isRanged);
      creature.animationState.index = attackAnim;
      // Attack-flagged clips keep the round action as hit-timing payload.
      const attackClip = combatAction.swAnimation || this.action.swAnimation;
      if(attackClip && isAttackAnimation(attackClip) && creature.combatData){
        creature.combatData.combatAction = creature.combatData.combatAction || (combatAction as any);
      }
    }

    const target = isCreature(combatAction.target)
      ? combatAction.target as Creature
      : undefined;

    // ResolveMelee/RangedAnimations gates only on the target being actually
    // dead (GetDeadTemp), never on predicted killingBlow — hits must react.
    if(target && !target.isDead?.()){
      let reaction: number;
      let shouldReact: boolean;
      const checkActionLengthOk = !!target.combatRound?.checkActionLengthAtTime(
        creature,
        animLength,
        0
      );

      if(isRanged){
        // ResolveRangedAnimations 
        const rolled: AttackResult[] = [];
        for(let i = 0; i < this.currentAttack; i++){
          const r = this.attackList[i]?.attackResult;
          if(typeof r === 'number') rolled.push(r);
        }
        if(!rolled.length && typeof combatAction.attackResult === 'number'){
          rolled.push(combatAction.attackResult);
        }
        reaction = CombatRound.pickRangedReaction({
          anyHit: CombatRound.rangedAttackHadLandingHit(rolled),
          targetLightsaberEquipped: this.isLightsaberEquipped(target),
          targetCastingBusy: CombatRound.isRangedDodgeBlockedAnimation(
            target.animationState?.index ?? 0
          ),
          targetEngaged: !!target.combatRound?.engaged,
        });
        shouldReact = CombatRound.canSyncRangedReaction({
          attackerEngaged: this.engaged,
          hasTargetCombatRound: !!target.combatRound,
          checkActionLengthOk,
        });
      }else{
        reaction = CombatRound.pickMeleeReaction(combatAction.attackResult);
        // ResolveMeleeAnimations:
        // engaged && (CheckActionLengthAtTime || resultsCalculated).
        shouldReact = CombatRound.canSyncMeleeReaction({
          engaged: this.engaged,
          resultsCalculated: !!combatAction.resultsCalculated,
          hasTargetCombatRound: !!target.combatRound,
          checkActionLengthOk,
        });
      }

      // stamps reaction metadata; do not wipe ranged travel delay
      // (ResolveRangedHit/Miss reaxn_delay) used for bolt flight.
      if(primary){
        primary.reaxnAnimation = reaction;
        primary.reaxnAnimLength = animLength;
        if(!primary.rangedAttack){
          primary.reaxnDelay = 0;
        }
      }

      if(CombatRound.isTooHelplessToReact(target)) shouldReact = false;

      if(shouldReact && reaction !== ModuleCreatureAnimState.READY){
        // Prefer combatanimations-mapped clip; if missing, SetAnimation(reaction)
        // so hits never leave a stale ATTACK clip (playTwoDAAnimation no-ops on undefined).
        let mapped: ReturnType<Creature['getDamageAnimation']> | undefined;
        if(reaction === ModuleCreatureAnimState.DAMAGE){
          mapped = target.getDamageAnimation( this.action.animationName );
        }else if(reaction === ModuleCreatureAnimState.PARRY){
          mapped = target.getParryAnimation( this.action.animationName );
        }else if(reaction === ModuleCreatureAnimState.DODGE){
          mapped = target.getDodgeAnimation( this.action.animationName );
        }
        duelLog(creature, 'anim:reaction', {
          target: duelWho(target),
          reaction: ModuleCreatureAnimState[reaction] ?? reaction,
          playback: mapped ? `mapped:${(mapped as any)?.name ?? '?'}` : 'setAnimationState',
          attackAnim: this.action.animationName,
          ranged: isRanged,
        });
        if(CombatRound.resolveMeleeReactionPlayback(mapped).mode === 'mapped'){
          target.playTwoDAAnimation(mapped);
          target.animationState.index = reaction;
        }else{
          target.setAnimationState(reaction);
        }
        // always decrements defender round length when reaction plays
        if(target.combatRound){
          target.combatRound.decrementRoundLength(animLength);
        }
      }else if(primary){
        duelLog(creature, 'anim:reaction-skip', {
          target: duelWho(target),
          reaction: ModuleCreatureAnimState[reaction] ?? reaction,
          shouldReact,
          engaged: this.engaged,
          targetEngaged: !!target.combatRound?.engaged,
          ranged: isRanged,
          cutscene: !!combatAction.resultsCalculated,
          checkActionLengthOk,
        });
        // else path: reaxn_animation = READY (0x2711)
        primary.reaxnAnimation = ModuleCreatureAnimState.READY;
      }
    }else{
      duelLog(creature, 'anim:reaction-blocked', {
        hasTarget: !!target,
        dead: !!target?.isDead?.(),
        killingBlow: this.attacksIncludeKillingBlow(),
      });
    }

  }

  /** Whether a creature is in no state to dodge, parry or flinch. */
  static isTooHelplessToReact(target: Creature): boolean {
    if(GameState.GameKey == GameEngineType.TSL) return isUnableToDeflect(target);
    return !!target.isDebilitated?.() || !!target.getDeadTemp?.();
  }

  /**
   * Check if the attacks include a killing blow
   * @returns True if the attacks include a killing blow, false otherwise
   */
  attacksIncludeKillingBlow(){
    for(let i = 0; i < 5; i++){
      if(this.attackList[i].killingBlow) return true;
    }
    return false;
  }

  /**
   * Convert the combat round to a GFF struct
   * SaveCombatRound (struct type 0xCADA)
   * @param structIdx - The index of the struct
   * @returns The GFF struct
   */
  toStruct(structIdx: number = 0xCADA){
    const struct = new GFFStruct(structIdx);
    const objId = (o: GameObject | undefined) =>
      o?.id ?? GameObjectConstant.OBJECT_INVALID;

    struct.addField(new GFFField(GFFDataType.BYTE, 'RoundStarted')).setValue(this.roundStarted ? 1 : 0);
    struct.addField(new GFFField(GFFDataType.BYTE, 'SpellCastRound')).setValue(this.spellCastRound ? 1 : 0);
    struct.addField(new GFFField(GFFDataType.BYTE, 'DeflectArrow')).setValue(this.deflectArrow ? 1 : 0);
    struct.addField(new GFFField(GFFDataType.BYTE, 'WeaponSucks')).setValue(this.weaponSucks ? 1 : 0);
    struct.addField(new GFFField(GFFDataType.DWORD, 'DodgeTarget')).setValue(objId(this.dodgeTarget));
    struct.addField(new GFFField(GFFDataType.DWORD, 'NewAttackTarget')).setValue(objId(this.newAttackTarget));
    struct.addField(new GFFField(GFFDataType.INT, 'Engaged')).setValue(this.engaged ? 1 : 0);
    struct.addField(new GFFField(GFFDataType.INT, 'Master')).setValue(this.master ? 1 : 0);
    struct.addField(new GFFField(GFFDataType.DWORD, 'MasterID')).setValue(objId(this.masterID));
    struct.addField(new GFFField(GFFDataType.BYTE, 'RoundPaused')).setValue(this.roundPaused ? 1 : 0);
    struct.addField(new GFFField(GFFDataType.DWORD, 'RoundPausedBy')).setValue(objId(this.roundPausedBy));
    struct.addField(new GFFField(GFFDataType.BYTE, 'InfinitePause')).setValue(this.infinitePause ? 1 : 0);
    struct.addField(new GFFField(GFFDataType.INT, 'PauseTimer')).setValue(this.pauseTimer || 0);
    struct.addField(new GFFField(GFFDataType.INT, 'Timer')).setValue(this.timer || 0);
    struct.addField(new GFFField(GFFDataType.INT, 'RoundLength')).setValue(this.roundLength || 0);
    struct.addField(new GFFField(GFFDataType.INT, 'OverlapAmount')).setValue(this.overlapAmount || 0);
    struct.addField(new GFFField(GFFDataType.INT, 'BleedTimer')).setValue(this.bleedTimer || 0);
    struct.addField(new GFFField(GFFDataType.BYTE, 'CurrentAttack')).setValue(this.currentAttack || 0);
    struct.addField(new GFFField(GFFDataType.WORD, 'AttackID')).setValue(this.attackID || 0);
    struct.addField(new GFFField(GFFDataType.BYTE, 'AttackGroup')).setValue(this.attackGroup || 0);
    struct.addField(new GFFField(GFFDataType.INT, 'ParryIndex')).setValue(this.parryIndex || 0);
    struct.addField(new GFFField(GFFDataType.INT, 'NumAOOs')).setValue(this.numAOOs || 0);
    struct.addField(new GFFField(GFFDataType.INT, 'NumCleaves')).setValue(this.numCleaves || 0);
    struct.addField(new GFFField(GFFDataType.INT, 'OnHandAttacks')).setValue(this.onHandAttacks || 0);
    struct.addField(new GFFField(GFFDataType.INT, 'OffHandAttacks')).setValue(this.offHandAttacks || 0);
    struct.addField(new GFFField(GFFDataType.INT, 'AdditAttacks')).setValue(this.additionalAttacks || 0);
    struct.addField(new GFFField(GFFDataType.INT, 'EffectAttacks')).setValue(this.effectAttacks || 0);
    struct.addField(new GFFField(GFFDataType.BYTE, 'ParryActions')).setValue(this.parryActions || 0);
    struct.addField(new GFFField(GFFDataType.INT, 'OffHandTaken')).setValue(this.offHandTaken ? 1 : 0);
    struct.addField(new GFFField(GFFDataType.INT, 'ExtraTaken')).setValue(this.extraTaken ? 1 : 0);

    const attackList = struct.addField(new GFFField(GFFDataType.LIST, 'AttackList'));
    for(let i = 0; i < 5; i++){
      attackList.addChildStruct(this.attackList[i].toStruct(0xAAEE));
    }

    const specAttackList = struct.addField(new GFFField(GFFDataType.LIST, 'SpecAttackList'));
    for(let i = 0; i < this.specialAttackList.length; i++){
      const spec = new GFFStruct(0xDAEE);
      const val = typeof this.specialAttackList[i] === 'number'
        ? this.specialAttackList[i]
        : 0;
      spec.addField(new GFFField(GFFDataType.WORD, 'SpecialAttack')).setValue(val);
      specAttackList.addChildStruct(spec);
    }

    // SpecAttackIdList — special_attack_id_list at SaveCombatRound
    const specAttackIdList = struct.addField(new GFFField(GFFDataType.LIST, 'SpecAttackIdList'));
    for(let i = 0; i < this.specialAttackIdList.length; i++){
      const spec = new GFFStruct(0xDAAE);
      spec.addField(new GFFField(GFFDataType.WORD, 'SpecialAttackId')).setValue(
        this.specialAttackIdList[i] | 0
      );
      specAttackIdList.addChildStruct(spec);
    }

    const schedList = struct.addField(new GFFField(GFFDataType.LIST, 'SchedActionList'));
    // Only what still waits its turn; the action under way has left the list.
    for(let i = 0; i < this.scheduledActionList.length; i++){
      schedList.addChildStruct(this.scheduledActionList[i].toStruct(0xDAEA));
    }

    return struct;
  }

  /**
   * LoadCombatRound
   * only restores when RoundStarted is non-zero.
   */
  fromStruct(struct: GFFStruct): boolean {
    if(!struct || !struct.hasField('RoundStarted')){
      return false;
    }
    const get = (label: string, fallback: number = 0) =>
      struct.hasField(label) ? struct.getFieldByLabel(label).getValue() : fallback;

    this.roundStarted = !!get('RoundStarted');
    if(!this.roundStarted){
      return false;
    }

    this.spellCastRound = !!get('SpellCastRound');
    this.deflectArrow = !!get('DeflectArrow', 1);
    this.weaponSucks = !!get('WeaponSucks');
    this.dodgeTargetObjectId = normalizeCombatObjectId(
      get('DodgeTarget', GameObjectConstant.OBJECT_INVALID)
    );
    this.newAttackTargetObjectId = normalizeCombatObjectId(
      get('NewAttackTarget', GameObjectConstant.OBJECT_INVALID)
    );
    this.dodgeTarget = lookupCombatObjectById(this.dodgeTargetObjectId);
    this.newAttackTarget = lookupCombatObjectById(this.newAttackTargetObjectId);
    this.roundPaused = !!get('RoundPaused');
    this.roundPausedByObjectId = normalizeCombatObjectId(
      get('RoundPausedBy', GameObjectConstant.OBJECT_INVALID)
    );
    this.roundPausedBy = lookupCombatObjectById(this.roundPausedByObjectId);
    this.infinitePause = false; // clears after load
    this.pauseTimer = get('PauseTimer');
    this.engaged = !!get('Engaged');
    this.master = !!get('Master');
    this.masterIDObjectId = normalizeCombatObjectId(
      get('MasterID', GameObjectConstant.OBJECT_INVALID)
    );
    this.masterID = lookupCombatObjectById(this.masterIDObjectId);
    this.duelPartnerObjectId = normalizeCombatObjectId(
      get('DuelPartner', GameObjectConstant.OBJECT_INVALID)
    );
    this.duelPartner = lookupCombatObjectById(this.duelPartnerObjectId);
    this.timer = get('Timer');
    this.roundLength = get('RoundLength', CombatRound.ROUND_LENGTH);
    this.overlapAmount = get('OverlapAmount');
    this.bleedTimer = get('BleedTimer');
    this.currentAttack = get('CurrentAttack');
    this.attackID = get('AttackID');
    this.attackGroup = get('AttackGroup');
    this.parryIndex = get('ParryIndex');
    this.numAOOs = get('NumAOOs', 1);
    this.numCleaves = get('NumCleaves', 1);
    this.onHandAttacks = get('OnHandAttacks');
    this.offHandAttacks = get('OffHandAttacks');
    this.additionalAttacks = get('AdditAttacks');
    this.effectAttacks = 0; // zeroes EffectAttacks on load
    this.parryActions = get('ParryActions');
    this.offHandTaken = !!get('OffHandTaken');
    this.extraTaken = !!get('ExtraTaken');

    if(struct.hasField('AttackList')){
      const list = struct.getFieldByLabel('AttackList').getChildStructs();
      for(let i = 0; i < 5; i++){
        if(!this.attackList[i]) this.attackList[i] = new CombatAttackData();
        if(list[i]) this.attackList[i].fromStruct(list[i]);
      }
    }

    this.specialAttackList = [];
    if(struct.hasField('SpecAttackList')){
      const list = struct.getFieldByLabel('SpecAttackList').getChildStructs();
      for(let i = 0; i < list.length; i++){
        if(list[i]?.hasField('SpecialAttack')){
          this.specialAttackList.push(list[i].getFieldByLabel('SpecialAttack').getValue());
        }
      }
    }

    this.specialAttackIdList = [];
    if(struct.hasField('SpecAttackIdList')){
      const list = struct.getFieldByLabel('SpecAttackIdList').getChildStructs();
      for(let i = 0; i < list.length; i++){
        if(list[i]?.hasField('SpecialAttackId')){
          this.specialAttackIdList.push(list[i].getFieldByLabel('SpecialAttackId').getValue());
        }
      }
    }

    this.scheduledActionList = [];
    if(struct.hasField('SchedActionList')){
      const list = struct.getFieldByLabel('SchedActionList').getChildStructs();
      for(let i = 0; i < list.length; i++){
        const action = new CombatRoundActionClass(this.owner);
        action.fromStruct(list[i], this.owner);
        this.scheduledActionList.push(action);
      }
    }

    // AttackList has no damageApplyDelay — resume unapplied swings from CurrentAttack
    this.restorePendingDamageTimers();

    return true;
  }

  /**
   * Re-resolve CombatRound object refs after all creatures/party are registered.
   * Mirrors PerceptionList deferred resolve — fromStruct may run before partners exist.
   */
  resolveObjectReferences(){
    if(this.dodgeTargetObjectId && !this.dodgeTarget){
      this.dodgeTarget = lookupCombatObjectById(this.dodgeTargetObjectId);
    }
    if(this.newAttackTargetObjectId && !this.newAttackTarget){
      this.newAttackTarget = lookupCombatObjectById(this.newAttackTargetObjectId);
    }
    if(this.roundPausedByObjectId && !this.roundPausedBy){
      this.roundPausedBy = lookupCombatObjectById(this.roundPausedByObjectId);
    }
    if(this.masterIDObjectId && !this.masterID){
      this.masterID = lookupCombatObjectById(this.masterIDObjectId);
    }
    if(this.duelPartnerObjectId && !this.duelPartner){
      this.duelPartner = lookupCombatObjectById(this.duelPartnerObjectId);
    }
    // The round attack target is not saved; the round starts with it equal
    // to DodgeTarget (unless the owner targeted itself).
    if(this.roundStarted && !this.attackTarget && this.dodgeTarget && this.dodgeTarget !== this.owner){
      this.attackTarget = this.dodgeTarget;
    }

    for(let i = 0; i < this.attackList.length; i++){
      this.attackList[i]?.resolveObjectReferences?.();
    }
    if(this.action){
      this.action.resolveObjectReferences();
    }
    for(let i = 0; i < this.scheduledActionList.length; i++){
      this.scheduledActionList[i]?.resolveObjectReferences();
    }

    // Neither game saves the duel partner; reconstruct from MasterID / targets when engaged.
    if(this.engaged && !this.duelPartner){
      if(!this.master && this.masterID){
        this.duelPartner = this.masterID;
      }else if(this.master){
        this.duelPartner =
          this.dodgeTarget ||
          this.action?.target ||
          this.scheduledActionList[0]?.target;
      }
    }

    this.wireBidirectionalDuelLinks();
    this.rehydrateCombatTargets();
  }

  /**
   * After individual resolve: ensure master ↔ slave duelPartner / masterID agree
   * so end combat round can release the slave.
   */
  wireBidirectionalDuelLinks(){
    if(!this.engaged || !this.owner){
      return;
    }
    if(this.master && this.duelPartner?.combatRound){
      const slave = this.duelPartner.combatRound;
      if(!slave.duelPartner){
        slave.duelPartner = this.owner;
      }
      if(!slave.masterID){
        slave.masterID = this.owner;
      }
      slave.engaged = true;
      slave.master = false;
    }else if(!this.master && this.masterID?.combatRound){
      const masterRound = this.masterID.combatRound;
      if(masterRound.engaged && masterRound.master && !masterRound.duelPartner){
        masterRound.duelPartner = this.owner;
      }
    }
  }

  /**
   * After load resolve: if the round is started but every attack sched target is
   * missing, retarget from DodgeTarget/NewAttackTarget or end the round so
   * OnEndRound / QueueAttackActions can requeue.
   */
  /**
   * First usable target among saved round references. A save can store the
   * creature's own id in these fields; a creature is never its own attack
   * target, and neither is a corpse.
   */
  private firstLoadedCombatTarget(candidates: (GameObject | undefined)[]): GameObject | undefined {
    return candidates.find((candidate) =>
      !!candidate &&
      candidate !== this.owner &&
      !(typeof candidate.isDead === 'function' && candidate.isDead())
    );
  }

  recoverEmptyOrInvalidScheduleAfterLoad(){
    if(!this.roundStarted){
      return;
    }

    const attackTypes = [
      CombatActionType.ATTACK,
      CombatActionType.ATTACK_USE_FEAT,
    ];
    const sched = this.scheduledActionList;
    const attackActions = sched.filter(
      (a) => a && attackTypes.indexOf(a.actionType) >= 0
    );

    // Non-attack sched (spell/equip) still present — leave alone.
    if(sched.length && !attackActions.length){
      return;
    }

    const hasValidAttackTarget = attackActions.some(
      (a) => !!(a.target?.id && a.target.id !== GameObjectConstant.OBJECT_INVALID)
    );
    if(hasValidAttackTarget){
      return;
    }

    // Empty schedule, or attack entries with no resolvable targets.
    const fallback = this.firstLoadedCombatTarget([
      this.newAttackTarget,
      this.attackTarget,
      this.dodgeTarget,
      (this.owner as Creature)?.combatData?.lastAttackTarget,
      this.duelPartner,
      !this.master ? this.masterID : undefined,
    ]);

    if(fallback && fallback.id && fallback.id !== GameObjectConstant.OBJECT_INVALID){
      for(let i = sched.length - 1; i >= 0; i--){
        const a = sched[i];
        if(
          attackTypes.indexOf(a.actionType) >= 0 &&
          !(a.target?.id && a.target.id !== GameObjectConstant.OBJECT_INVALID)
        ){
          sched.splice(i, 1);
        }
      }
      if(!sched.length && isCreature(this.owner)){
        const creature = this.owner as Creature;
        creature.combatData.lastAttackTarget = fallback;
        creature.combatData.lastAttemptedAttackTarget = fallback;
        this.attackTarget = fallback;
        this.setAttackTarget(fallback);
        // A round that already had its swing asks for the next one as it ends.
        if(!this.currentAttack) queueAttackActions(creature);
      }
      return;
    }

    this.endCombatRound();
  }

  /**
   * Seed CombatData attack targets from resolved CombatRound refs.
   * does not GFF-persist lastAttackTarget — reconstruct after load.
   */
  rehydrateCombatTargets(){
    if(!this.roundStarted || !this.owner){
      return;
    }
    const cd = (this.owner as Creature).combatData;
    if(!cd){
      return;
    }
    const target = this.firstLoadedCombatTarget([
      this.newAttackTarget,
      this.attackTarget,
      this.dodgeTarget,
      this.action?.target,
      this.scheduledActionList[0]?.target,
      !this.master ? this.masterID : undefined,
      this.duelPartner,
    ]);
    if(!target){
      return;
    }
    if(!cd.lastAttackTarget){
      cd.lastAttackTarget = target;
    }
    if(!cd.lastAttemptedAttackTarget){
      cd.lastAttemptedAttackTarget = target;
    }
  }

  /**
   * After LoadCombatRound: attacks already past CurrentAttack are done; remaining
   * AttackList entries with rolled damage resume via ReaxnDelay (or immediate).
   */
  private restorePendingDamageTimers(){
    const current = this.currentAttack | 0;
    for(let i = 0; i < 5; i++){
      const attack = this.attackList[i];
      if(!attack) continue;
      if(i < current){
        attack.damageApplied = true;
        attack.damageApplyDelay = -1;
        continue;
      }
      let hasDamage = false;
      for(let d = 0; d < 15; d++){
        const v = attack.damageList[d]?.damageValue;
        if(typeof v === 'number' && v >= 0){
          hasDamage = true;
          break;
        }
      }
      if(hasDamage && !attack.damageApplied){
        attack.damageApplyDelay = Math.max(0, attack.reaxnDelay | 0);
      }
    }
  }

  /**
   * Tell the player how an attack went. A shot is told when it leaves the
   * muzzle, a swing when it lands, and each only once. What a shot caused is
   * told when it lands, `flightMs` later.
   */
  reportAttack(attack: CombatAttackData, flightMs: number = 0){
    const log = attack?.log;
    if(!log) return;
    attack.log = undefined;
    const owner = this.owner as Creature;
    const target = attack.reactObject;
    const damage = attack.getTotalDamage();
    queueWaitingFeedback(log, owner, target, flightMs);
    logAttack({
      attacker: owner,
      defender: target,
      defenderIsCreature: isCreature(target),
      log,
      result: attack.attackResult,
      attackTotal: attack.toHitTotal,
      defense: attack.targetDefense,
      damage,
      summary: () => formatAttackSummaryFeedback({
        attacker: owner,
        defender: target,
        attackResult: attack.attackResult,
        toHitTotal: attack.toHitTotal,
        targetDefense: attack.targetDefense,
        // The difficulty scales what the party takes.
        damage: isCreature(target) && target.isPartyMember()
          ? Math.trunc(damage * getDifficultyOptMultiplier())
          : damage,
        feat: log.feat,
        critical: !!log.threat?.confirmed || attack.attackResult === AttackResult.CRITICAL_HIT,
        sneakAttack: attack.sneakAttack,
        coupDeGrace: attack.coupDeGrace,
        automaticHit: log.natural20,
        automaticMiss: log.natural1,
        stateType: attack.setStateType,
      }).message,
    });
  }

  /**
   * Calculate the ability modifier for the given value
   * @param val - The value to calculate the modifier for
   * @returns The ability modifier
   */
  static GetMod(val=0){
    return Math.floor( ( val - 10 ) / 2 );
  }

}
