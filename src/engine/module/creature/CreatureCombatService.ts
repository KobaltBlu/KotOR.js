import { MathUtils } from "@math";
import { ActionParameterType } from '@core/enums/actions/ActionParameterType';
import { ActionType } from '@core/enums/actions/ActionType';
import { AttackResult } from '@core/enums/combat/AttackResult';
import { BaseItemType } from '@core/enums/combat/BaseItemType';
import { CombatActionType } from '@core/enums/combat/CombatActionType';
import { CombatFeatType } from '@core/enums/combat/CombatFeatType';
import {
  CombatMode,
  COMBAT_MODE_ACTIVITY_BIT,
  COMBAT_MODE_ACTIVITY_MASK,
} from '@core/enums/combat/CombatMode';
import { WeaponType } from '@core/enums/combat/WeaponType';
import { WeaponWield } from '@core/enums/combat/WeaponWield';
import { GameEffectDurationType } from '@core/enums/effects/GameEffectDurationType';
import { GameEffectSetStateType } from '@core/enums/effects/GameEffectSetStateType';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ModuleCreatureAmbientState } from '@core/enums/module/ModuleCreatureAmbientState';
import { AILevel } from '@core/enums/module/AILevel';
import { ModuleCreatureAnimState } from '@core/enums/module/ModuleCreatureAnimState';
import { GameObjectConstant } from '@core/enums/module/GameObjectConstant';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { SkillType } from '@core/enums/nwscript/SkillType';
import { StandardFaction } from '@core/enums/nwscript/StandardFaction';
import { SSFType } from '@core/enums/resource/SSFType';
import { BitWise } from '@core/utility/BitWise';
import type { Action } from '@engine/actions/Action';
import {
  CombatRound,
  CombatRoundAction,
  resolveAnimations2DARow,
} from '@engine/combat';
import {
  COMBAT_STATE_DURATION_MS,
  END_ROUND_SCRIPT_INTERVAL_MS,
  ExcitedDurationRow,
  getExcitedDurationMs,
  hasLivingCombatTarget,
  setClientCombatMode,
  updateClientCombatMode,
} from '@engine/combat/combatEngagement';
import {
  isChoreographedMeleeWeapon,
  resolveChoreographedState,
} from '@engine/combat/combatDueling';
import { ensureCombatDispatcher } from '@engine/combat/combatDispatcher';
import { getNearestEnemy } from '@engine/combat/nearestEnemy';
import type { GameEffect } from '@engine/effects/GameEffect';
import { getActiveSetStateType } from '@engine/effects/setStateEffect';
import { isAnimation2DAFlagSet } from '@engine/module/animation/animation2daFlag';
import { WIELD_GESTURE_LENGTH } from '@engine/module/animation/combatWieldDigit';
import type { SWAnimation } from '@engine/rules/SWAnimation';
import { resolveOverlayStopFlags } from '@engine/module/animation/resolvePlaybackMode';
import { TalentFeat } from '@engine/talents/TalentFeat';
import { TalentObject } from '@engine/talents/TalentObject';
import type { TalentSkill } from '@engine/talents/TalentSkill';
import { TalentSpell } from '@engine/talents/TalentSpell';
import { TalentObjectType } from '@engine/enums/engine/TalentObjectType';
import { UIIconTimerType } from '@engine/enums/engine/UIIconTimerType';
import { OdysseyModelAnimation } from '@engine/odyssey';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { EngineModeController } from '@engine/runtime/EngineModeController';
import { GameState } from '@engine/runtime/GameState';
import type { Creature } from '@engine/module/creature/Creature';
import { GameObject } from '@engine/module/game-object/GameObject';
import { isCreature } from '@engine/module/guards/isCreature';
import { isDoor } from '@engine/module/guards/isDoor';
import type { Item } from '@engine/module/Item';
import { itemForTalent, useItemPower } from '@engine/combat/useItemPower';
import {
  getDefaultRuntimeContext,
  type GameObjectRuntimeContext,
} from '@engine/runtime/context';

/** You cannot enter stealth mode while in combat. */
const FEEDBACK_NO_STEALTH_IN_COMBAT = 0x3c;
/** How near the player must be to hear a battle cry, in metres. */
const BATTLE_CRY_RANGE = 30;
/** How near a party member in trouble must be for others to join in, in metres. */
const PARTY_ALERT_RANGE = 30;
/** The number TSL scripts keep on a creature about the fight it is in. */
const TSL_COMBAT_LOCAL_NUMBER = 8;
/** Seconds before the same creature can flourish again, from a script or (TSL) the player. */
const FLOURISH_DELAY = 1;
/** Weapon classes the flourish key works with in K1: one-handed, two-handed and paired melee weapons. */
const K1_FLOURISH_CLASSES: readonly number[] = [2, 3, 4];
/** Weapon classes it does nothing with in TSL. */
const TSL_NO_FLOURISH_CLASSES: readonly number[] = [1, 8];

/** Scripts set this flag on Darth Nihilus while the player may not attack him (TSL). */
const NIHILUS_OFF_LIMITS_FLAG = 52;

function isOffLimits(target: GameObject): boolean {
  return GameState.GameKey === GameEngineType.TSL &&
    target.getTag?.()?.toLowerCase() === 'darthnihilus' &&
    !!target.getLocalBoolean(NIHILUS_OFF_LIMITS_FLAG);
}

export class CreatureCombatService {
  private flourishDelay = 0;

  constructor(
    private readonly host: Creature,
    private readonly runtime: GameObjectRuntimeContext = getDefaultRuntimeContext(),
  ) {}

  /**
   * Apply delayed damage entries (pain SSF). May reduce HP to death mid-tick.
   */
  processDamageList(delta = 0){
    let elLen = this.host.damageList.length - 1;
    for(let i = elLen; i >= 0; i--){
      this.host.damageList[i].delay -= delta;
      if(this.host.damageList[i].delay <= 0){
        this.host.subtractHP(this.host.damageList[i].amount);

        let painsound = MathUtils.randInt(0, 1);
        switch(painsound){
          case 1:
            this.host.playSoundSet(SSFType.PAIN_2);
          break;
          default:
            this.host.playSoundSet(SSFType.PAIN_1);
          break;
        }

        this.host.damageList.splice(i, 1);
      }
    }
  }

  /**
   * Combat-side AI tick: timers, client combat mode, combat/casting.
   */
  updateCombatTick(delta = 0){
    this.updateCombatStateTimer(delta);
    this.updateEndRoundScript(delta);
    this.updateExcitedDuration(delta);
    updateClientCombatMode(this.host);
    this.updateCombat(delta);
    this.updateCasting(delta);
  }

  /**
   * AIUpdate AI-level self-adjustment.
   * Party/PC → VERY_HIGH; combat → NORMAL; else LOW (area occupied) or VERY_LOW.
   */
  adjustAILevel(){
    const scheduler = this.runtime.getAiScheduler();
    if(!scheduler) return;

    // Party / PC always VERY_HIGH
    if((this.host.isPlayer || this.host.isPM || this.host.isPartyMember()) && this.host.aiLevel !== AILevel.VERY_HIGH){
      scheduler.setAILevel(this.host, AILevel.VERY_HIGH);
      return;
    }

    if(this.host.isPlayer || this.host.isPM || this.host.isPartyMember()) return;

    if(this.host.combatData?.combatState){
      if(this.host.aiLevel < AILevel.NORMAL){
        scheduler.setAILevel(this.host, AILevel.NORMAL);
      }
      return;
    }

    // Demote non-combat NORMAL → LOW/VERY_LOW based on players in area
    if(this.host.aiLevel === AILevel.NORMAL){
      const party = this.runtime.getParty?.() ?? [];
      const areaOccupied = (this.host.area as any)?.playersInArea > 0 ||
        (party.length > 0 && this.host.area === this.runtime.getModule()?.area);
      scheduler.setAILevel(this.host, areaOccupied ? AILevel.LOW : AILevel.VERY_LOW);
    }
  }

  updateCombat(delta = 0){
    // this.host.combatData.update(delta);
    this.host.combatRound.update(delta);

    // Schedule with pending work but no ActionCombat (WAITING-splice /
    // ClearAllActions keep-schedule) — restore the dispatcher so drain can resume.
    ensureCombatDispatcher(this.host);

    if(this.host.combatData.lastAttackTarget instanceof GameObject && this.host.combatData.lastAttackTarget.isDead()){
      this.host.combatData.clearTarget(this.host.combatData.lastAttackTarget);
    }

    if(this.host.combatData.lastAttacker instanceof GameObject && this.host.combatData.lastAttacker.isDead())
      this.host.combatData.lastAttacker = undefined;

    if(this.host.combatData.lastAttemptedAttackTarget instanceof GameObject && this.host.combatData.lastAttemptedAttackTarget.isDead())
      this.host.combatData.lastAttemptedAttackTarget = undefined;

    if(this.host.combatData.lastAttemptedSpellTarget instanceof GameObject && this.host.combatData.lastAttemptedSpellTarget.isDead())
      this.host.combatData.lastAttemptedSpellTarget = undefined;

    if(this.host.combatData.lastDamager instanceof GameObject && this.host.combatData.lastDamager.isDead())
      this.host.combatData.lastDamager = undefined;

    if(this.host.combatData.lastHostileActor instanceof GameObject && this.host.combatData.lastHostileActor.isDead())
      this.host.assignHostileActor(undefined, true);

    if(this.host.combatData.lastSpellAttacker instanceof GameObject && this.host.combatData.lastSpellAttacker.isDead())
      this.host.combatData.lastSpellAttacker = undefined;

    if(this.host.isDead()){
      this.host.clearTarget();
      this.host.combatRound.clearActions();
    }

    // New attacks for the controlled PC are queued only when a combat round
    // ends (CombatRound.endCombatRound → queueAttackActions). Doing it every
    // tick here would re-target straight after Disengage.
    if(!this.host.isHostileCombatEngaged() && !this.host.combatData.combatState){
      if(this.host.animationState.index == ModuleCreatureAnimState.READY){
        this.host.setAnimationState(ModuleCreatureAnimState.PAUSE);
      }
    }
  }

  updateCasting(delta = 0){
    // Live spell casts are owned by area.spellInstances (ticked/disposed in Area).
    // The legacy per-creature casting array is never populated; nothing to tick here.
  }

  clearTarget(){
    this.host.combatData.lastAttackTarget = undefined;
    this.host.combatData.lastDamager = undefined;
  }

  setCombatEngaged(reason: ExcitedDurationRow = ExcitedDurationRow.Damage){
    const wasCombat = this.host.combatData.combatState;
    this.host.setCombatState(true, reason);
    this.host.setExcitedState(reason);
    // ActionMenuAttack / engage → client SetCombatMode(1)
    setClientCombatMode(this.host, true);
    // RemoveCombatInvisibilityEffects on hostile engagement
    if(!wasCombat){
      this.host.removeCombatInvisibilityEffects();
    }
  }

  broadcastCombatStateToParty(other?: GameObject){
    const otherCreature = isCreature(other)
      ? (other as Creature)
      : undefined;

    const combatReasonFor = (subject: Creature): ExcitedDurationRow => {
      if(!otherCreature){
        return ExcitedDurationRow.SpellCast;
      }
      // BroadcastCombatStateToParty
      // reason 1 (Damage) when other's last attack/spell target is subject.
      const data = otherCreature.combatData;
      if(
        data.lastAttackTarget === subject ||
        data.lastSpellTarget === subject ||
        data.lastAttemptedAttackTarget === subject ||
        data.lastAttemptedSpellTarget === subject
      ){
        return ExcitedDurationRow.Damage;
      }
      return ExcitedDurationRow.SpellCast;
    };

    const selfOrMissing = !other || other === this.host;
    const hostileToOther = !!other && this.host.getReputation(other) < 11;
    if(selfOrMissing || hostileToOther){
      this.host.setCombatState(true, combatReasonFor(this.host));
    }

    if(this.host.plot){
      return;
    }

    const members: Creature[] = (this.host.isPartyMember() || this.host.faction?.id === 0)
      ? (this.runtime.getParty?.() ?? [])
      : (this.host.faction?.creatures ?? []);

    for(let i = 0; i < members.length; i++){
      const member = members[i];
      if(!member || member.isDead()){
        continue;
      }

      const range = this.host.isPartyMember() ? PARTY_ALERT_RANGE : member.getPerceptionRangePrimary();
      const dx = this.host.position.x - member.position.x;
      const dy = this.host.position.y - member.position.y;
      const dz = this.host.position.z - member.position.z;
      const heardAnywhere = GameState.GameKey === GameEngineType.TSL && this.host.forceAlwaysUpdate;
      if(!heardAnywhere && dx * dx + dy * dy + dz * dz > range * range){
        continue;
      }

      // : GetReputation(member, arg1) < 11 — skip when other is self/friendly
      if(other && member.getReputation(other) >= 11){
        continue;
      }
      if(!other){
        continue;
      }

      member.setCombatState(true, combatReasonFor(member));
      member.setExcitedState(ExcitedDurationRow.Damage);
    }
  }

  resolveInitiative(){
    // Party / player-UI creatures  → 0; others → 1
    this.host.combatAiRefreshPending = (this.runtime.getParty?.() ?? [])?.indexOf(this.host) < 0;
    if(!this.host.combatData.combatState){
      this.host.setCombatState(true, ExcitedDurationRow.SpellCast);
    }
  }

  resetExcitedDuration(){
    this.host.setCombatEngaged(ExcitedDurationRow.Damage);
  }

  setCombatState(active: boolean, reason: number = ExcitedDurationRow.Damage, fake: boolean = false){
    // Neutral bystanders never count as fighting.
    if(this.host.faction?.id === StandardFaction.NEUTRAL) active = false;
    if(!active && GameState.GameKey === GameEngineType.TSL && this.host.isPartyMember()){
      this.host.setLocalNumber(TSL_COMBAT_LOCAL_NUMBER, 0);
    }
    this.host.fakeCombatState = active && fake;
    // A living creature's weapons follow its combat state: lightsabers ignite
    // when combat starts and power down when it ends, however it ends (the
    // combat timer running out, its target dying, a surrender).
    const changed = !!this.host.combatData.combatState !== !!active;
    if(changed && !this.host.isDead() && !this.host.getDeadTemp()){
      this.host.weaponPowered(active);
    }
    if(!active){
      this.host.combatData.combatState = false;
      this.host.combatStateTimer = 0;
      this.host.combatStateReason = 0;
      // SetCombatState(0) clears attempted/current attack+spell targets
      this.host.combatData.lastAttemptedAttackTarget = undefined;
      this.host.combatData.lastAttackTarget = undefined;
      this.host.combatData.lastAttemptedSpellTarget = undefined;
      this.host.combatData.lastSpellTarget = undefined;
      // SetCombatState(0): ClearAllAttacks + RemoveAllActions, then
      // end combat round if a round is in progress. Mirrors combat-round teardown here.
      if(this.host.combatRound){
        if(this.host.combatRound.specialAttackList){
          this.host.combatRound.specialAttackList.length = 0;
        }
        this.host.combatRound.clearActions();
        if(this.host.combatRound.roundStarted){
          this.host.combatRound.endCombatRound({ skipQueueAttackActions: true });
        }
      }
      this.host.combatData.forgetLastRound?.();
      // Client combat camera follows SetCombatMode, not SetCombatState.
      return;
    }
    if(
      changed && reason === ExcitedDurationRow.Damage && !this.host.isPartyMember() &&
      Math.random() < 0.3
    ){
      this.playBattleCry();
    }
    // A fight takes the player out of free look.
    if(changed && this.host.isPartyMember() && GameState.Mode === EngineMode.FREELOOK){
      EngineModeController.SetEngineMode(EngineMode.INGAME);
    }
    if(changed) this.host.lookAt?.(undefined);
    this.host.combatData.combatState = true;
    this.host.combatStateTimer = COMBAT_STATE_DURATION_MS;
    // : Damage reason (1) sticks; SpellCast (2) does not overwrite it.
    if(this.host.combatStateReason !== ExcitedDurationRow.Damage){
      this.host.combatStateReason = reason;
    }
  }

  /** Shout one of the five battle cries, if the player is within 30 metres. */
  playBattleCry(){
    const player = this.runtime.getCurrentPlayer?.();
    if(!player || !this.host.area || player.area !== this.host.area) return;
    if(player.position.distanceTo(this.host.position) > BATTLE_CRY_RANGE) return;
    this.host.playSoundSet(SSFType.BATTLE_CRY_1 + Math.floor(Math.random() * 5));
  }

  /** A party member shouts on about one attack in ten. */
  onAttackStarted(){
    if(this.host.isPartyMember() && Math.random() < 0.1) this.playBattleCry();
  }

  setExcitedState(row: ExcitedDurationRow | number){
    const duration = getExcitedDurationMs(row);
    if(duration <= this.host.excitedDuration){
      return;
    }
    this.host.excitedDuration = duration;
    // : GetClientObjectByObjectId must succeed (controlled PC)
    if(this.host !== this.runtime.getCurrentPlayer?.()){
      return;
    }
    const area = this.host.area;
    if(!area){
      return;
    }
    // GetNearestEnemy(this.host, 30.0, OBJECT_INVALID, OBJECT_INVALID)
    if(getNearestEnemy(this.host, 30)){
      area.playBattleMusic(true);
    }
  }

  removeCombatInvisibilityEffects(){
    const effects = this.host.effects ? this.host.effects.slice() : [];
    for(let i = 0; i < effects.length; i++){
      const e = effects[i];
      if(!e) continue;
      if(e.type === GameEffectType.EffectInvisibility && e.getInt(0) === 1){
        this.host.removeEffect(e);
      }else if(e.type === GameEffectType.EffectSanctuary){
        this.host.removeEffect(e);
      }
    }
    if(this.host.stealthMode){
      this.host.setStealthMode(false);
    }
  }

  cancelExcitedDuration(){
    const hadExcited = this.host.excitedDuration > 0;
    this.host.excitedDuration = 0;
    if(hadExcited && this.host === this.runtime.getCurrentPlayer?.() && this.host.area){
      this.host.area.playBattleMusic(false);
    }
  }

  updateCombatStateTimer(delta = 0){
    if(this.host.instantItemCooldownMs > 0){
      this.host.instantItemCooldownMs = Math.max(0, this.host.instantItemCooldownMs - (1000 * delta));
    }
    if(this.host.isDead()){
      if(this.host.combatData.combatState){
        this.host.cancelCombat();
      }
      return;
    }
    if(!this.host.combatData.combatState) return;
    // Being drawn into a fight ends stealth, however it happened.
    if(this.host.stealthMode && this.host.combatStateReason === ExcitedDurationRow.Damage){
      this.host.setStealthMode(false);
    }
    if(this.host.fakeCombatState) return;
    this.host.combatStateTimer -= (1000 * delta);
    if(this.host.combatStateTimer <= 0){
      if(this.host.isActivelyPursuingCombatTarget()){
        this.host.combatStateTimer = COMBAT_STATE_DURATION_MS;
        return;
      }
      this.host.setCombatState(false, this.host.combatStateReason);
      if(this.host.animationState.index == ModuleCreatureAnimState.READY){
        this.host.setAnimationState(ModuleCreatureAnimState.PAUSE);
      }
      this.host.weaponPowered(false);
    }
  }

  /**
   * TSL runs the end-of-round script every 3 seconds of combat in which the
   * creature neither attacks, casts, uses an item nor holds a total defense,
   * the controlled character included. Each of those starts the count again.
   */
  updateEndRoundScript(delta = 0){
    if(GameState.GameKey !== GameEngineType.TSL) return;
    if(!this.host.combatData.combatState || this.host.isDead()) return;
    if(this.host.endRoundScriptTimer <= 0){
      this.host.runEndRoundScript();
      this.host.endRoundScriptTimer = END_ROUND_SCRIPT_INTERVAL_MS;
    }
    this.host.endRoundScriptTimer -= 1000 * delta;
  }

  isActivelyPursuingCombatTarget(): boolean {
    if(!hasLivingCombatTarget(this.host)){
      return false;
    }
    if(this.host.combatRound?.action?.target && !this.host.combatRound.action.target.isDead?.()){
      return true;
    }
    const queue = this.host.actionQueue;
    if(!queue?.length){
      return false;
    }
    for(let i = 0; i < queue.length; i++){
      const action = queue[i];
      if(!action) continue;
      if(action.type === ActionType.ActionPhysicalAttacks){
        return true;
      }
      if(action.type === ActionType.ActionMoveToPoint){
        const moveTarget = action.getParameter?.(4);
        if(
          moveTarget &&
          (
            moveTarget === this.host.combatData.lastAttackTarget ||
            moveTarget === this.host.combatData.lastAttemptedAttackTarget ||
            moveTarget === this.host.combatRound?.action?.target ||
            moveTarget === this.host.combatRound?.attackTarget ||
            moveTarget === this.host.combatRound?.newAttackTarget
          )
        ){
          return true;
        }
      }
    }
    return false;
  }

  updateExcitedDuration(delta = 0){
    this.flourishDelay = Math.max(0, this.flourishDelay - delta);
    if(this.host.isDead()){
      if(this.host.excitedDuration > 0){
        this.host.excitedDuration = 0;
        if(this.host === this.runtime.getCurrentPlayer?.() && this.host.area){
          this.host.area.playBattleMusic(false);
        }
      }
      return;
    }
    if(this.host.excitedDuration > 0){
      this.host.excitedDuration -= (1000 * delta);
      if(this.host.excitedDuration <= 0){
        this.host.excitedDuration = 0;
        if(this.host === this.runtime.getCurrentPlayer?.() && this.host.area){
          this.host.area.playBattleMusic(false);
        }
      }
    }
  }

  isDueling(): boolean {
    if(!(BitWise.InstanceOf(this.host.combatData.lastAttackTarget?.objectType, GameObjectType.Creature))) return false;
    const target = this.host.combatData.lastAttackTarget as Creature;
    if(target.combatData.lastAttackTarget != this.host) return false;
    return resolveChoreographedState(this.host, target);
  }

  isDuelingWeaponEquipped(){
    return isChoreographedMeleeWeapon(this.host);
  }

  isDuelingObject( oObject: GameObject ){
    if(!(oObject instanceof GameObject)) return false;
    if(this.host.combatData.lastAttackTarget != oObject) return false;
    if(oObject.combatData.lastAttackTarget != this.host) return false;
    return resolveChoreographedState(this.host, oObject);
  }

  /**
   * Player attack input: queue the attack, then remember the order when it is
   * for a different enemy.
   */
  playerAttackCreature(target: GameObject, feat?: TalentFeat){
    if(!target || target.isDead() || isOffLimits(target)) return;
    this.attackCreature(target, feat);
    this.joinPlayerAttack(target);
    this.host.combatData.setPlayerOrderedTarget(target);
  }

  /** TSL: companions with nothing to attack take on the enemy the player picked, unless in solo mode. */
  private joinPlayerAttack(target: GameObject){
    if(GameState.GameKey !== GameEngineType.TSL || GameState.SOLOMODE) return;
    if(!BitWise.InstanceOf(target.objectType, GameObjectType.Creature)) return;
    const party = this.runtime.getParty?.() ?? [];
    if(party.indexOf(this.host) < 0) return;
    for(let i = 1; i < party.length; i++){
      const member = party[i];
      if(member === this.host || member.isDead() || member.combatData.lastAttemptedAttackTarget) continue;
      member.attackCreature(target);
      member.combatData.playerOrderedTarget = target;
    }
  }

  attackCreature(
    target: GameObject, feat?: TalentFeat, _isCutsceneAttack = false,
    attackDamage = 0, attackAnimation?: number | string, attackResult?: AttackResult
  ){
    // Legacy CutsceneAttack callers still pass the 3rd-arg true path
    if(_isCutsceneAttack){
      const animRow = typeof attackAnimation === 'number'
        ? attackAnimation
        : -1;
      this.host.addCutsceneAttackActions(
        target,
        animRow,
        attackResult ?? AttackResult.MISS,
        attackDamage
      );
      return;
    }

    if(target == undefined)
      return;

    // A new attack order ends a Disengage.
    if(this.host.combatRound) this.host.combatRound.disengaged = false;

    if(target == this.host)
      target = (this.runtime.getParty?.() ?? [])[0];

    if(target.isDead())
      return;

    // A door that stands open is no longer worth hitting.
    if(isDoor(target) && target.isPassable())
      return;

    // AddAttackActions — sticky GetAttemptedAttackTarget
    this.host.combatData.setAttemptedAttackTargetIfInvalid(target);

    let combatAction = new CombatRoundAction();
    combatAction.actionType = CombatActionType.ATTACK;
    combatAction.target = target;
    combatAction.animation = ModuleCreatureAnimState.ATTACK;
    combatAction.animationTime = 1500;

    if(feat){
      combatAction.actionType = CombatActionType.ATTACK_USE_FEAT;
      combatAction.setFeat(feat);
    }

    this.host.combatRound.addAction(combatAction);

    if(target === GameState.PartyManager.getCurrentPlayer?.()){
      (target as Creature).combatData.orderedAttacker = this.host;
    }

    // AddAttackActions → BroadcastCombatStateToParty(this.host, this.host.id)
    this.host.broadcastCombatStateToParty(this.host);
    // ActionMenuAttack → SetCombatMode(1) on the attacker
    setClientCombatMode(this.host, true);

    if(!this.host.actionQueue.actionTypeExists(ActionType.ActionCombat)){
      const action = getDefaultRuntimeContext().createAction('ActionCombat', 0xFFFF);
      this.host.actionQueue.add(action);
    }

  }

  addCutsceneAttackActions(
    target: GameObject,
    animationRow: number,
    attackResult: AttackResult,
    damage: number
  ){
    // passes oTarget through; ResolveAttack filters creature/door/placeable
    if(!target){
      return;
    }

    this.host.combatData.setAttemptedAttackTargetIfInvalid(target);

    const combatAction = new CombatRoundAction(this.host);
    combatAction.actionType = CombatActionType.ATTACK;
    combatAction.target = target;
    // animation_id = 0x2719 (ATTACK)
    combatAction.animation = ModuleCreatureAnimState.ATTACK;
    // (combatStretch + 3000) / 2 — stretch defaults to 0
    combatAction.animationTime = Math.floor((0 + CombatRound.ROUND_LENGTH) / 2);
    combatAction.resultsCalculated = true;
    combatAction.attackAnimation = animationRow | 0;
    combatAction.attackResult = attackResult;
    combatAction.attackDamage = damage | 0;

    const row = resolveAnimations2DARow(combatAction.attackAnimation);
    if(row?.name){
      combatAction.animationName = String(row.name);
      combatAction.swAnimation = OdysseyModelAnimation.GetAnimation2DA(combatAction.animationName);
    }

    this.host.combatRound.addAction(combatAction);

    // : no BroadcastCombatStateToParty on cutscene path
    // internal field==0 (PC) + client object: transient AI refresh + ClearAllActions(1)
    if(this.host.isPC){
      this.host.refreshTransientAIState();
      this.host.clearAllActions(true);
    }

    if(!this.host.actionQueue.actionTypeExists(ActionType.ActionCombat)){
      const action = getDefaultRuntimeContext().createAction('ActionCombat', 0xFFFF);
      this.host.actionQueue.add(action);
    }
  }

  addCutsceneMoveActions(
    destObject: GameObject | undefined,
    position: { x: number; y: number; z: number },
    shouldRun: number
  ){
    const combatAction = new CombatRoundAction(this.host);
    combatAction.actionType = CombatActionType.ATTACK_CUTSCENE_MOVE;
    combatAction.target = destObject;
    combatAction.moveToPosition = {
      x: position.x,
      y: position.y,
      z: position.z,
    };
    combatAction.shouldRun = shouldRun ? 1 : 0;

    this.host.combatRound.addAction(combatAction);

    // AddCutsceneMoveActions — same PC ClearAllActions(1) gate as attack
    if(this.host.isPC){
      this.host.refreshTransientAIState();
      this.host.clearAllActions(true);
    }

    if(!this.host.actionQueue.actionTypeExists(ActionType.ActionCombat)){
      const action = getDefaultRuntimeContext().createAction('ActionCombat', 0xFFFF);
      this.host.actionQueue.add(action);
    }
  }

  refreshTransientAIState(){
    // Placeholder for transient AI field reset + action walk.
  }

  useTalent(talent: TalentObject, oTarget: GameObject): Action {
    let action: Action;
    if(!(talent instanceof TalentObject) || this.host.getCommadable?.() === false){
      return action;
    }

    if((talent.objectType & TalentObjectType.TalentSpell) !== 0){
      // A power the creature carries as an item (a grenade, a medpac) is
      // used from that item; only otherwise is it cast as a spell.
      const carried = itemForTalent(this.host, talent);
      if(carried){
        useItemPower(this.host, carried, talent.id, oTarget);
        return action;
      }
      (talent as TalentSpell).useTalentOnObject(oTarget, this.host);
      return action;
    }

    if((talent.objectType & TalentObjectType.TalentFeat) !== 0){
      const combatAction = new CombatRoundAction();
      combatAction.actionType = CombatActionType.ATTACK_USE_FEAT;
      combatAction.target = oTarget;
      combatAction.setFeat(talent as TalentFeat);
      this.host.combatRound.addAction(combatAction);
      if(!this.host.actionQueue.actionTypeExists(ActionType.ActionCombat)){
        this.host.actionQueue.add(getDefaultRuntimeContext().createAction('ActionCombat', 0xFFFF));
      }
      return action;
    }

    if((talent.objectType & TalentObjectType.TalentSkill) !== 0){
      (talent as TalentSkill).useTalentOnObject(oTarget, this.host);
    }
    return action;
  }

  cancelCombat(){
    this.host.clearAllActions(true);
    // Heavy SetCombatState(0) already clears combat-round attacks/actions + ends the round.
    this.host.setCombatState(false);
    this.host.clearTarget();
    // assign hostile actor(INVALID, force)
    this.host.assignHostileActor(undefined, true);
    // ClearHostileActionsVersus(null): drop every queued hostile action group.
    this.host.clearHostileActionsVersus(undefined);
    if(this.host.combatRound){
      if(this.host.combatRound.roundStarted){
        this.host.combatRound.endCombatRound({ skipQueueAttackActions: true });
      }
      this.host.combatRound.clearActions();
    }
    // Client SetCombatMode(0) — UI/camera bit (distinct from stance clearCombatMode).
    setClientCombatMode(this.host, false);
    // Stance / CounterSpell activity bits.
    this.host.clearCombatMode();
    this.host.releaseFacingLock?.();
    this.host.resetOverlayAnimationState();
    if(this.host.animationState.index == ModuleCreatureAnimState.READY){
      this.host.setAnimationState(ModuleCreatureAnimState.PAUSE);
    }
  }

  surrenderToEnemies(retainSelfBuffs: boolean = false){
    this.host.cancelCombat();
    this.host.clearAllEffects(retainSelfBuffs);

    // walks area game_objects (GetCreatureByGameObjectID). Party members
    // are removed from area.creatures on join — include them like GetObjectsInShape.
    const nearby = (this.host.constructor as typeof import("@engine/module/creature/Creature").Creature).collectSurrenderNearbyCreatures(
      this.host.area?.creatures,
      (this.runtime.getParty?.() ?? []),
    );

    if(nearby.length){
      const origin = this.host.position;
      const radiusSq = 250 * 250; // 62500 — not the NWScript 10m comment
      for(let i = 0; i < nearby.length; i++){
        const other = nearby[i];
        if(!other || other === this.host) continue;
        const dx = other.position.x - origin.x;
        const dy = other.position.y - origin.y;
        const dz = other.position.z - origin.z;
        if(dx * dx + dy * dy + dz * dz > radiusSq) continue;
        // GetReputation(self, other) < 11
        if(this.host.getReputation(other) >= 11) continue;
        other.cancelCombat();
        other.clearAllEffects(retainSelfBuffs);
      }
    }

    // AddMember to FactionManager's primary faction (repute row 0 = Player)
    const playerFaction = GameState.FactionManager?.factions?.get(0);
    if(playerFaction && this.host.faction !== playerFaction){
      this.host.faction?.removeMember?.(this.host);
      this.host.faction = playerFaction;
      this.host.factionId = playerFaction.id;
      playerFaction.addMember(this.host);
    }
  }

  clearVisibleList(){
    this.host.perceptionList = [];
    this.host.requestLook();
    this.host.updatePerceptionList(0);
  }

  clearHostileActionsVersus(versus?: Creature){
    if(!this.host.actionQueue?.length) return;
    const hostileTypes = [
      ActionType.ActionPhysicalAttacks,
      ActionType.ActionCastSpell,
      ActionType.ActionItemCastSpell,
    ];
    const groups = new Set<number>();
    for(let i = 0; i < this.host.actionQueue.length; i++){
      const action = this.host.actionQueue[i];
      if(!action) continue;
      if(!hostileTypes.includes(action.type)) continue;
      if(!versus){
        groups.add(action.groupId);
        continue;
      }
      if(!action.parameters?.length) continue;
      for(let p = 0; p < action.parameters.length; p++){
        if(action.getParameter(p) === versus){
          groups.add(action.groupId);
          break;
        }
      }
    }
    if(!groups.size) return;
    for(let i = this.host.actionQueue.length - 1; i >= 0; i--){
      if(groups.has(this.host.actionQueue[i].groupId)){
        this.host.actionQueue.splice(i, 1);
      }
    }
  }

  /**
   * Make creatures that attack this one, or cast at it, drop it and leave
   * combat, party members included. `only` limits it to one creature.
   */
  pacifyCreature(only?: Creature){
    const others = new Set<Creature>(only ? [only] : [
      ...(this.host.area?.creatures ?? []),
      ...(this.runtime.getParty?.() ?? []),
    ]);
    for(const other of others){
      if(!other || other === this.host) continue;

      const cd = other.combatData;
      const engaged =
        cd.lastAttackTarget === this.host ||
        cd.lastAttemptedAttackTarget === this.host ||
        cd.lastHostileActor === this.host ||
        cd.lastSpellTarget === this.host ||
        cd.lastAttemptedSpellTarget === this.host;
      if(!engaged) continue;

      other.setCombatState(false);
      if(other.combatRound?.attackTarget === this.host) other.combatRound.attackTarget = undefined;
      if(cd.lastHostileActor === this.host) other.assignHostileActor(undefined, true);
      other.clearHostileActionsVersus(this.host);
    }
  }

  /**
   * TSL CreatureFlourishWeapon: ignored for a second after the last one, so
   * overlapping cutscene scripts don't restart the move.
   */
  flourishForScript(){
    if(this.flourishDelay > 0 || this.host.getHP() <= 0) return;
    this.flourish();
    this.flourishDelay = FLOURISH_DELAY;
  }

  /** The flourish key. Not every weapon answers it, and TSL also refuses it where weapons are put away. */
  flourishForPlayer(){
    const weaponClass = this.host.getCombatAnimationWeaponType();
    if(GameState.GameKey !== GameEngineType.TSL){
      if(K1_FLOURISH_CLASSES.includes(weaponClass)) this.flourish();
      return;
    }
    if(this.flourishDelay > 0 || this.host.area?.restrictMode || TSL_NO_FLOURISH_CLASSES.includes(weaponClass)) return;
    this.flourish();
    this.flourishDelay = FLOURISH_DELAY;
  }

  /** The same second holds back another weapon swap by the player. False while it runs. */
  startSwapDelay(): boolean {
    if(this.flourishDelay > 0) return false;
    this.flourishDelay = FLOURISH_DELAY;
    return true;
  }

  flourish(){
    // PlayerFlourishWeapons: PowerItem + SetCombatState(1, 2);
    // moving → SetOverlayAnimation(MELEE_WIELD 0x27ad); standing → InsertFireForget(MELEE_COMBAT_WIELD 0x27ae).
    this.host.setCombatState(true, ExcitedDurationRow.SpellCast);
    let isSimple = this.host.isSimpleCreature();
    let weaponType = this.host.getCombatAnimationWeaponType();
    
    if(isSimple || !weaponType){ return; }

    this.host.weaponPowered(true);
    const moving = this.host.isFlourishMoving();

    if(moving){
      // Body/head overlay (G*F1, overlay=1) — drive keeps walk/run on base slot.
      this.playWieldOverlay();
      // does not play body g*w1 clips on weapon MDLs here — PowerItem only.
      return;
    }

    // Standing: fire-forget body gesture (InsertFireForgetAnimation MELEE_COMBAT_WIELD, 0x5dc).
    const combatWield = this.host.animationConstantToAnimation(ModuleCreatureAnimState.MELEE_COMBAT_WIELD);
    // Not every weapon has a flourish; without one only the fighting stance shows.
    if(!combatWield) return;
    const duration = WIELD_GESTURE_LENGTH;
    if(this.queueWieldGesture(ModuleCreatureAnimState.MELEE_COMBAT_WIELD, combatWield)) return;
    this.host.setAnimationState(ModuleCreatureAnimState.MELEE_COMBAT_WIELD);
    // Ensure clip resolves even if setAnimationState left animation undefined for edge types.
    if(!this.host.animationState.animation && combatWield){
      this.host.animationState.animation = combatWield;
      this.host.animationState.started = false;
    }
    this.host.gestureState = {
      serverId: ModuleCreatureAnimState.MELEE_COMBAT_WIELD,
      animation: combatWield || this.host.animationState.animation,
      started: false,
      remaining: duration,
      active: true,
    };
  }

  /** Swing the weapon with the upper body only, so the legs go on walking. */
  private playWieldOverlay(){
    const wieldOverlay = this.host.animationConstantToAnimation(ModuleCreatureAnimState.MELEE_WIELD);
    if(!wieldOverlay?.name) return;
    this.host.overlayAnimationState = {
      animationIndex: ModuleCreatureAnimState.MELEE_WIELD,
      animationName: wieldOverlay.name.toLowerCase(),
      animation: wieldOverlay,
      started: false,
      speed: 1,
      stopFlag: resolveOverlayStopFlags(ModuleCreatureAnimState.MELEE_WIELD),
    };
  }

  /** Let a swing or other one-shot in progress finish before the weapon is shown off. */
  private queueWieldGesture(serverId: ModuleCreatureAnimState, clip: SWAnimation): boolean {
    const current = this.host.animationState;
    const name = current?.animation?.name;
    if(
      !current?.started || !name || this.host.isDebilitated() ||
      !isAnimation2DAFlagSet(current.animation.fireforget) ||
      !this.host.model?.animationManager?.isLeadingBaseNamed?.(name)
    ) return false;
    current.next = [clip];
    this.host.gestureState = {
      serverId,
      animation: clip,
      started: false,
      remaining: WIELD_GESTURE_LENGTH,
      active: true,
    };
    return true;
  }

  playDrawAnimation(){
    if(this.host.isSimpleCreature()){ return; }
    const weaponType = this.host.getCombatAnimationWeaponType();
    if(!weaponType){ return; }

    // EquipItem → SetCombatState(1, 2) for hand slots when not instant.
    this.host.setCombatState(true, ExcitedDurationRow.SpellCast);
    this.host.weaponPowered(true);

    if(GameState.GameKey === GameEngineType.TSL && this.host.isFlourishMoving()){
      this.playWieldOverlay();
      return;
    }

    const draw = this.host.animationConstantToAnimation(ModuleCreatureAnimState.FLOURISH);
    // PlayDrawAnimation always uses 1500ms (0x5dc), not clip length.
    const duration = 1.5;
    if(draw && this.queueWieldGesture(ModuleCreatureAnimState.FLOURISH, draw)) return;
    this.host.setAnimationState(ModuleCreatureAnimState.FLOURISH);
    if(!this.host.animationState.animation && draw){
      this.host.animationState.animation = draw;
      this.host.animationState.started = false;
    }
    this.host.gestureState = {
      serverId: ModuleCreatureAnimState.FLOURISH,
      animation: draw || this.host.animationState.animation,
      started: false,
      remaining: duration,
      active: true,
    };
  }

  isHostileCombatEngaged(): boolean {
    return !!(this.host.combatData.combatState && this.host.combatStateReason === ExcitedDurationRow.Damage);
  }

  /** Weapons a script has turned on or off stay that way until it lets go of them. */
  private weaponPowerHeld = false;

  /**
   * SetLightsaberPowered: a script turns the weapons on or off, or lets the
   * game decide again. In TSL nothing holds them there (hold = false): the next
   * thing that switches them, such as a fight, does.
   */
  overrideWeaponPower(override: boolean, powered: boolean, transition: boolean, hold: boolean): void {
    this.weaponPowerHeld = false;
    if(!override){ return; }
    this.weaponPowered(powered, transition);
    this.weaponPowerHeld = hold;
  }

  weaponPowered(on: boolean = false, transition: boolean = true): void {
    if(this.weaponPowerHeld){ return; }
    const weaponType = this.host.getCombatAnimationWeaponType();
    const isSimple = this.host.isSimpleCreature();
    if(isSimple || !weaponType){ return; }

    this.host.equipment.LEFTHAND?.setPowered(on, transition);
    this.host.equipment.RIGHTHAND?.setPowered(on, transition);
  }

  isStealthCapable(): boolean {
    if(this.host.area?.restrictMode) return false;
    if(!this.host.getCanUseSkill(SkillType.STEALTH)) return false;
    const belt = this.host.equipment?.BELT;
    const hide = this.host.equipment?.HIDE;
    const isStealthDevice = (item: Item) =>
      !!item && (
        item.baseItemId === BaseItemType.STEALTH_UNIT ||
        item.baseItem?.itemType === 0x2c
      );
    if(isStealthDevice(belt)) return true;
    if(isStealthDevice(hide)) return true;
    return this.host.statsService.canAlwaysSneak();
  }

  setStealthMode(enabled: boolean){
    const next = !!enabled;
    if(this.host.stealthMode === next) return;
    this.host.stealthMode = next;
    this.updateStealthSpeedLimit();
    this.host.activity = next ? (this.host.activity | 1) : (this.host.activity & ~1);
    this.host.stealthVisuals?.setState(next, !!GameState.isLoadingSave);
    // Walking and running switch to (or from) the stealth walk at once.
    const moving = this.host.animationState?.index;
    if(moving === ModuleCreatureAnimState.WALKING || moving === ModuleCreatureAnimState.RUNNING){
      this.host.setAnimationState(moving);
    }
    // Stealth hides by skill alone. Older saves of ours also carry a permanent
    // invisibility from it, which would outlast the mode.
    if(!next){
      for(const effect of (this.host.effects ?? []).slice()){
        if(
          effect?.type === GameEffectType.EffectInvisibility && effect.getInt(0) === 1 &&
          effect.getDurationType() === GameEffectDurationType.PERMANENT && effect.getCreator() === this.host
        ){
          this.host.removeEffect(effect);
        }
      }
    }
  }

  /**
   * Stealth keeps a creature from running, through a speed limit effect of its
   * own that is saved with it. TSL's Stealth Run feat lifts it.
   */
  private updateStealthSpeedLimit(){
    const isStealthLimit = (effect: GameEffect) =>
      effect?.type === GameEffectType.EffectLimitMovementSpeed &&
      effect.getDurationType() === GameEffectDurationType.INNATE &&
      effect.getInt(0) === 1;
    for(const effect of (this.host.effects ?? []).filter(isStealthLimit)){
      this.host.removeEffect(effect);
    }
    if(!this.host.stealthMode) return;
    if(GameState.GameKey === GameEngineType.TSL && this.host.getHasFeat(CombatFeatType.STEALTH_RUN)) return;

    const limit = new GameState.GameEffectFactory.EffectLimitMovementSpeed();
    limit.setCreator(this.host);
    limit.setDurationType(GameEffectDurationType.INNATE);
    limit.setInt(0, 1);
    this.host.addEffect(limit);
  }

  setDetectMode(enabled: boolean){
    const next = !!enabled;
    if(this.host.detectMode === next) return;
    this.host.detectMode = next;
    // A loaded creature comes back detecting: drop the limit its stealth left.
    this.updateStealthSpeedLimit();
  }

  setActivity(bits: number, enable: boolean, _param3: number = 0){
    const mask = bits | 0;
    if(!mask) return;
    if(enable && (this.host.activity & mask) === mask){
      return;
    }

    // Entering / clearing a combat-mode bit clears other unlocked combat-mode bits
    if(
      ((mask & COMBAT_MODE_ACTIVITY_MASK) !== 0 && enable) ||
      (mask === COMBAT_MODE_ACTIVITY_MASK && !enable)
    ){
      for(const bit of [0x100, 0x200, 0x400, 0x800, 0x1000, 0x2000]){
        if((this.host.activity & bit) !== 0 && (this.host.activityLocked & bit) === 0 && (mask & bit) === 0){
          this.host.setActivity(bit, false, 0);
        }
      }
    }

    // Skill-mode group 0xf8 exclusivity (simplified)
    if(((mask & 0xf8) !== 0 && enable) || (mask === 0xf8 && !enable)){
      for(const bit of [0x08, 0x10, 0x20, 0x40, 0x80]){
        if((this.host.activity & bit) !== 0 && (this.host.activityLocked & bit) === 0 && (mask & bit) === 0){
          this.host.setActivity(bit, false, 0);
        }
      }
    }

    if(enable){
      this.host.activity |= mask;
    }else{
      this.host.activity &= ~mask;
    }

    if((mask & 1) !== 0){
      if(enable){
        if((this.host.activity & 0xc) === 0){
          this.host.setStealthMode(true);
        }else{
          this.host.activity &= ~1;
        }
      }else{
        this.host.setStealthMode(false);
      }
    }
    if((mask & 2) !== 0){
      this.host.setDetectMode(enable);
    }
    // dialog-stop (4) left as no-op beyond the bit itself (StopDialog on clear)
  }

  activityManager(reason: number){
    if(reason === 4){
      if((this.host.activity & 1) !== 0 && (this.host.activityLocked & 1) === 0){
        this.host.activity &= ~1;
        this.host.setStealthMode(false);
      }
      if((this.host.activity & 4) !== 0 && (this.host.activityLocked & 4) === 0){
        this.host.activity &= ~4;
      }
      if((this.host.activity & 8) !== 0 && (this.host.activityLocked & 8) === 0){
        this.host.activity &= ~8;
      }
      return;
    }

    if((this.host.activityLocked & COMBAT_MODE_ACTIVITY_MASK) !== COMBAT_MODE_ACTIVITY_MASK){
      for(const bit of [0x100, 0x200, 0x400, 0x800, 0x1000, 0x2000]){
        if((this.host.activity & bit) !== 0 && (this.host.activityLocked & bit) === 0){
          this.host.setActivity(bit, false, 0);
        }
      }
      this.host.activity &= ~COMBAT_MODE_ACTIVITY_MASK;
    }

    if(reason === 1){
      if((this.host.activity & 1) !== 0 && (this.host.activityLocked & 1) === 0){
        this.host.activity &= ~1;
        this.host.setStealthMode(false);
      }
      if((this.host.activity & 4) !== 0 && (this.host.activityLocked & 4) === 0){
        this.host.activity &= ~4;
      }
      for(const bit of [0x08, 0x10, 0x20, 0x40, 0x80]){
        if((this.host.activity & bit) !== 0 && (this.host.activityLocked & bit) === 0){
          this.host.activity &= ~bit;
        }
      }
    }
  }

  setCombatMode(mode: number, forceImmediate: boolean = false){
    const next = (mode | 0) as CombatMode;

    if(!forceImmediate && next === this.host.combatMode){
      return;
    }

    if(!forceImmediate && next !== CombatMode.COUNTERSPELL && this.host.combatRound?.roundStarted){
      this.host.pendingCombatMode = next;
      return;
    }

    const prev = this.host.combatMode;
    this.host.combatMode = next;
    this.applyCombatModeActivityTransition(prev, next);
  }

  private applyCombatModeActivityTransition(prev: CombatMode, next: CombatMode){
    if(next === CombatMode.MODE_1){
      this.host.setActivity(0x400, true, 0);
      return;
    }
    if(prev === CombatMode.MODE_1){
      this.host.setActivity(0x400, false, 0);
      // stops here when leaving mode 1; still apply next when forced
      if(next === CombatMode.NONE) return;
    }

    if(next === CombatMode.MODE_2){
      this.host.setActivity(0x100, true, 0);
      return;
    }
    if(prev === CombatMode.MODE_2){
      this.host.setActivity(0x100, false, 0);
      if(next === CombatMode.NONE) return;
    }

    if(next === CombatMode.MODE_3){
      this.host.setActivity(0x200, true, 0);
      return;
    }
    if(prev === CombatMode.MODE_3){
      this.host.setActivity(0x200, false, 0);
      if(next === CombatMode.NONE) return;
    }

    if(next === CombatMode.COUNTERSPELL){
      this.host.setActivity(0x800, true, 0);
      return;
    }
    if(prev === CombatMode.COUNTERSPELL){
      this.host.setActivity(0x800, false, 0);
      if(next === CombatMode.NONE) return;
    }

    if(next === CombatMode.MODE_5){
      this.host.setActivity(0x1000, true, 0);
      return;
    }
    if(prev === CombatMode.MODE_5){
      this.host.setActivity(0x1000, false, 0);
      if(next === CombatMode.NONE) return;
    }

    if(next === CombatMode.MODE_6){
      this.host.setActivity(0x2000, true, 0);
      return;
    }
    if(prev === CombatMode.MODE_6){
      this.host.setActivity(0x2000, false, 0);
    }
  }

  enterCounterSpellMode(){
    this.host.activityManager(4);
    if(this.host.combatMode === CombatMode.COUNTERSPELL){
      return;
    }
    const prev = this.host.combatMode;
    this.host.combatMode = CombatMode.COUNTERSPELL;
    if(prev === CombatMode.MODE_1){
      this.host.setActivity(0x400, false, 0);
    }else if(prev === CombatMode.MODE_2){
      this.host.setActivity(0x100, false, 0);
    }else if(prev === CombatMode.MODE_3){
      this.host.setActivity(0x200, false, 0);
    }else{
      this.host.setActivity(0x800, true, 0);
    }
  }

  clearCombatMode(){
    this.host.pendingCombatMode = -1;
    if(this.host.combatMode === CombatMode.NONE) return;
    const prev = this.host.combatMode;
    this.host.combatMode = CombatMode.NONE;
    this.applyCombatModeActivityTransition(prev, CombatMode.NONE);
  }

  toggleStealthMode(){
    if(!this.host.isStealthCapable()) return false;
    if(!this.host.stealthMode && this.host.combatData.combatState){
      GameState.FeedbackMessageManager?.SendFeedbackMessage?.(FEEDBACK_NO_STEALTH_IN_COMBAT);
      return false;
    }
    this.host.setStealthMode(!this.host.stealthMode);
    return this.host.stealthMode;
  }

  getDebilitatedState(): number {
    // Prefer highest SetState (priority).
    if(isCreature(this.host)){
      const highest = getActiveSetStateType(this.host as Creature);
      if(highest > 0) return highest;
      // ambient_animation_state = 9 while force-pushed.
      const ambient = (this.host as Creature).ambientAnimState | 0;
      if(ambient === ModuleCreatureAmbientState.PRONE_FORCE_PUSHED){
        return GameEffectSetStateType.FORCEPUSH;
      }
    }
    const e = this.host.effects.find(eff => eff?.type == GameEffectType.EffectSetState);
    return e ? (e.getInt(0) | 0) : 0;
  }

  isDebilitated(){
    // Every state below comes from one of two effects, and most creatures have neither.
    const effects = this.host.effects;
    if(effects){
      let any = false;
      for(let i = 0; i < effects.length && !any; i++){
        const e = effects[i];
        any = !!e?.applied && (e.type === GameEffectType.EffectSetState || e.type === GameEffectType.EffectKnockdown);
      }
      if(!any) return false;
    }
    // TSL leaves a confused creature able to act; K1 counts it as debilitated.
    return (this.host.isConfused() && GameState.GameKey !== GameEngineType.TSL)
      || this.host.isStunned()
      || this.host.isDroidStunned()
      || this.host.isParalyzed()
      || this.host.isFrightened()
      || this.host.isSleeping()
      || this.host.isChoking()
      || this.host.isForcePushed()
      || this.host.isHorrified()
      || this.host.isWhirlwind()
      || this.host.isCrushed()
      || this.host.isHeld()
      || this.host.isMindTricked()
      || this.host.isDroidScrambled()
      || this.host.isKnockedDown();
  }

  getEquippedWeaponType(){
    let lWeapon = this.host.equipment.LEFTHAND;
    let rWeapon = this.host.equipment.RIGHTHAND;
    let claw1 = this.host.equipment.CLAW1;
    let claw2 = this.host.equipment.CLAW2;
    let claw3 = this.host.equipment.CLAW3;

    if(rWeapon){
      return (rWeapon.getWeaponType());
    }

    if(lWeapon){
      return (lWeapon.getWeaponType());
    }

    if(claw1){
      return (claw1.getWeaponType());
    }

    if(claw2){
      return (claw2.getWeaponType());
    }

    if(claw3){
      return (claw3.getWeaponType());
    }

    return 0;
  }

  isRangedEquipped(){
    if(this.host.equipment.RIGHTHAND){
      return this.host.equipment.RIGHTHAND.isRangedWeapon();
    }

    if(this.host.equipment.LEFTHAND){
      return this.host.equipment.LEFTHAND.isRangedWeapon();
    }

    if(this.host.equipment.CLAW1){
      return this.host.equipment.CLAW1.isRangedWeapon();
    }

    if(this.host.equipment.CLAW2){
      return this.host.equipment.CLAW2.isRangedWeapon();
    }

    if(this.host.equipment.CLAW3){
      return this.host.equipment.CLAW3.isRangedWeapon();
    }

    return false;
  }
}
