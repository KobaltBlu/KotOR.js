import { getForceBodyCostSplit } from "@engine/effects/EffectForceBody";
import { logPowerUsed, sendFeedbackTo } from "@engine/combat/combatLog";
import { END_ROUND_SCRIPT_INTERVAL_MS } from "@engine/combat/combatEngagement";
import { CombatMessage, noteCombatApproach, setMemberCombatMessage } from "@engine/combat/combatMessages";
import { Vector3 } from "@math";
import { canUseForcePowersByAIState } from "@engine/module/creature/aiState";
import { Action } from "@engine/actions/Action";
import { SpellCastInstance } from "@engine/combat";
import {
  getSpellCastAnimState,
  getSpellConjureAnimState,
  INSTANT_CAST_ANIM,
  INSTANT_CAST_PAUSE_MS,
} from "@engine/combat/spellCastAnims";
import { passesSpellKnownGate, canTargetSpellCastByPerception, endActivitiesForCast } from "@engine/combat/spellCastGates";
import { SPECIAL_ABILITY_CLASS } from "@engine/module/creature/specialAbilities";
import { shouldBindSpellCastToCaster } from "@engine/combat/spellSelfTarget";
import { ExcitedDurationRow } from "@engine/combat/combatEngagement";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionType } from "@core/enums/actions/ActionType";
import { GameObjectConstant } from "@core/enums/module/GameObjectConstant";
import { GameState } from "@engine/runtime/GameState";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { isCreature } from "@engine/module/guards/isCreature";
import { isGameObject } from "@engine/module/guards/isGameObject";
import { isPlaceable } from "@engine/module/guards/isPlaceable";
import type { Placeable } from "@engine/module/Placeable";

/** Parse spells.2da conjure/cast/catch time to milliseconds. */
function spellTimeMs(value: unknown, fallback: number = 0): number {
  const n = typeof value === 'number' ? value : parseFloat(String(value ?? ''));
  if(isNaN(n) || n < 0) return fallback;
  if(n > 0 && n < 20) return n * 1000;
  return n;
}

/** packs bInstantSpell in bit 30 of the projectile-path dword. */
const INSTANT_CAST_FLAG = 0x40000000;
/** Held fast, the caster can't finish the power. */
const FEEDBACK_ENTANGLED = 0x41;

/**
 * ActionCastSpell class.
 *
 * cast-spell action — phase gate on conjure/cast/catch,
 * entangled fail, RemoveSpellActionFromRound on fail/complete, duel pause sync.
 *
 * @file ActionCastSpell.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class ActionCastSpell extends Action {

  spell: any = {}
  targetPosition: Vector3 = new Vector3();
  spellCastInstance: SpellCastInstance | undefined;
  private castStarted = false;
  /** True once force points for this cast have been spent. */
  private forceSpent = false;
  /** What is left of the catch at the end, once it has begun. */
  private catchLeftMs: number | undefined;

  constructor( actionId: number = -1, groupId: number = -1 ){
    super(actionId, groupId);
    this.type = ActionType.ActionCastSpell;

    //PARAMS
    // 0 - int: nSpellId (spells.2da row index)
    // 1 - int: nClassIndex (caster class index, or -1 for cheat/force menu)
    // 2 - int: nDomainLevel (domain level, default 0)
    // 3 - int: nMetaMagic (metamagic cost/flags, default 0)
    // 4 - int: bCheat (cheat cast flag: 1 = free cast, 0 = normal)
    // 5 - dword: oTarget (target object id or OBJECT_INVALID)
    // 6 - float: target x
    // 7 - float: target y
    // 8 - float: target z
    // 9 - int: nProjectilePath (+ bit 30 = bInstantSpell flag 0x40000000)
    // 10 - int: nFeatId (feat id associated with cast, -1 if none)
    // 11 - int: nOverrideSpellId (override spell id, -1 if none)
    // 12 - int: bFakeCast (1 = visuals only)

  }

  get isFake(): boolean {
    return this.getParameter<number>(12) === 1;
  }

  /** cast-spell action instant path (param flags bit 30). */
  get isInstant(): boolean {
    return ((this.getParameter<number>(9) || 0) & INSTANT_CAST_FLAG) !== 0;
  }

  /**
   * Cheat cast — param 1 === -1 (NWScript bCheat / FakeSpell).
   * Param 11 is override spell id (−1 = none), not a cheat flag.
   */
  get isCheat(): boolean {
    return this.getParameter<number>(1) === -1;
  }

  /** The power comes from the caster's special abilities, not from a class. */
  get isSpecialAbility(): boolean {
    return this.getParameter<number>(1) === SPECIAL_ABILITY_CLASS;
  }

  dispose(){
    // SpellCastAndImpact is fire-and-forget — after castStarted the
    // area.spellInstances flight must not be interrupted by action dispose.
    if(
      !this.castStarted &&
      this.spellCastInstance &&
      !this.spellCastInstance.completed
    ){
      this.spellCastInstance.interrupt();
    }
    this.spellCastInstance = undefined;
    super.dispose();
  }

  resolveTarget(): boolean {
    const targetObj = this.getParameter<GameObject>(5);
    const x = this.getParameter<number>(6);
    const y = this.getParameter<number>(7);
    const z = this.getParameter<number>(8);

    if(isGameObject(targetObj)){
      this.target = targetObj;
      this.targetPosition.copy(targetObj.position);
      return true;
    }

    if(typeof x === 'number' && typeof y === 'number' && typeof z === 'number'){
      this.target = undefined;
      this.targetPosition.set(x, y, z);
      return true;
    }

    return false;
  }

  private isCasterBlocked(owner: Creature): boolean {
    // A dazed AI state (e.g. just after Force Push) also locks out Force powers.
    return !!(owner.isDead() || owner.isDebilitated() || owner.silenced) ||
      !canUseForcePowersByAIState(owner);
  }

  /** ArcaneSpellFailure percent → random cast fail */
  private rollArcaneSpellFailure(owner: Creature): boolean {
    const pct = owner.arcaneSpellFailure || 0;
    if(pct <= 0) return false;
    return (Math.floor(Math.random() * 100) + 1) <= pct;
  }

  private isEntangled(owner: Creature): boolean {
    return !!owner.isEntangled?.();
  }

  /**
   * GetForceItemMask vs spell forbid/require masks.
   * Fail when forbidden bits overlap, or required bits are missing.
   */
  private failsForceItemMask(owner: Creature, castSpell: any): boolean {
    const forbid = castSpell?.forbiditemmask | 0;
    const require = castSpell?.requireitemmask | 0;
    if(!forbid && !require) return false;
    const mask = owner.getForceItemMask?.() ?? 0;
    if((forbid & mask) !== 0) return true;
    if((require & mask) !== require) return true;
    return false;
  }

  private applyConjureAnim(owner: Creature, castSpell: any){
    const anim = castSpell?.getConjureAnimState?.()
      ?? getSpellConjureAnimState(castSpell?.castanim);
    if(owner.combatRound?.action){
      owner.combatRound.action.animation = anim;
    }
    owner.setAnimationState(anim);
  }

  private applyCastAnim(owner: Creature, castSpell: any){
    const anim = castSpell?.getCastAnimState?.()
      ?? getSpellCastAnimState(castSpell?.castanim);
    if(!anim) return;
    if(owner.combatRound?.action){
      owner.combatRound.action.animation = anim;
    }
    owner.setAnimationState(anim);
  }

  private isTargetInvalid(): boolean {
    if(!this.target) return false;
    if(!isCreature(this.target)){
      return false;
    }
    return !!this.target.isDead?.();
  }

  private failCast(owner: Creature, status: ActionStatus): ActionStatus {
    if(this.spellCastInstance && !this.spellCastInstance.completed){
      this.spellCastInstance.interrupt();
    }
    this.spellCastInstance = undefined;
    this.castStarted = false;
    this.forceSpent = false;
    const round = owner.combatRound;
    if(round){
      round.removeSpellActionFromRound();
      round.processPendingCombatActions?.();
      round.unpauseRound?.(owner);
      if(round.engaged && round.duelPartner?.combatRound){
        round.duelPartner.combatRound.unpauseRound?.(round.duelPartner);
      }
    }
    return status;
  }

  private spellPauseMs(castSpell: any): number {
    const conj = spellTimeMs(castSpell?.getConjureTime?.() ?? castSpell?.conjtime, 3000);
    const cast = spellTimeMs(castSpell?.getCastTime?.() ?? castSpell?.casttime, 0);
    const catchT = spellTimeMs(castSpell?.getCatchTime?.() ?? castSpell?.catchtime, 0);
    return Math.max(1, conj + cast + catchT);
  }

  private pauseCasterAndPartner(owner: Creature, pauseMs: number){
    const combatRound = owner.combatRound;
    if(!combatRound) return;

    combatRound.pauseRound(owner, pauseMs);
    combatRound.decrementRoundLength?.(pauseMs);

    // : when engaged, pause the duel partner for the same duration
    if(combatRound.engaged && combatRound.duelPartner?.combatRound){
      const partnerRound = combatRound.duelPartner.combatRound;
      partnerRound.pauseRound(combatRound.duelPartner, pauseMs);
      partnerRound.decrementRoundLength?.(pauseMs);
    }
  }

  private faceCastTarget(owner: Creature){
    // AddCastSpellActions queues ChangeFacingObject / FacingPoint —
    // animate turn (FacePoint snaps every tick).
    if(this.target){
      owner.setFacingLock(this.target);
    }else{
      owner.releaseFacingLock(false);
      owner.setFacing(
        Math.atan2(
          owner.position.y - this.targetPosition.y,
          owner.position.x - this.targetPosition.x
        ) + Math.PI / 2,
        false
      );
    }
  }

  /**
   * Every cast ends stealth; a hostile one also puts the caster in combat.
   */
  private applyHostileActivity(owner: Creature, castSpell: any){
    const hostile = (castSpell?.hostilesetting | 0) === 1;
    endActivitiesForCast(owner, castSpell?.id);
    if(hostile){
      owner.setCombatState?.(true, ExcitedDurationRow.SpellCast);
      owner.broadcastCombatStateToParty?.(owner);
      owner.setExcitedState?.(ExcitedDurationRow.SpellCast);
      owner.removeCombatInvisibilityEffects?.();
    }
  }

  /**
   * The power is ready to go: only now are the Force points spent, and only
   * now does being held fast stop it. Returns false when it fizzles.
   */
  private finishConjuring(caster: Creature, castSpell: any): boolean {
    if(this.isSpecialAbility && !this.forceSpent){
      if(!caster.statsService.spendSpecialAbility(castSpell.id)) return false;
      this.forceSpent = true;
    }
    if(!this.isCheat && !this.forceSpent){
      if(!caster.unreadySpell(castSpell)) return false;
      this.forceSpent = true;
      const split = getForceBodyCostSplit(caster.statsService.getForceBodyLevel(), caster.getAdjustedForcePointCost(castSpell));
      logPowerUsed(caster, castSpell, { baseCost: castSpell.forcepoints | 0, cost: split.fp, vitality: split.hp });
    }
    if(this.isEntangled(caster)){
      caster.setAnimationState(ModuleCreatureAnimState.READY);
      sendFeedbackTo(caster, FEEDBACK_ENTANGLED);
      return false;
    }
    return true;
  }

  /** The caster puts a hand out for what comes back to it. True while it does. */
  private catchThrown(owner: Creature, delta: number): boolean {
    const spell = this.spellCastInstance?.spell || this.spell;
    if(this.isFake || String(spell?.catchanim ?? '').toLowerCase() !== 'catch') return false;
    this.catchLeftMs ??= spellTimeMs(spell.getCatchTime?.() ?? spell.catchtime, 0);
    if(this.catchLeftMs <= 0) return false;
    this.catchLeftMs -= delta * 1000;
    owner.setAnimationState(ModuleCreatureAnimState.CATCH_SABER);
    return true;
  }

  private startSpellInstance(castTarget: GameObject | undefined, castSpell: any, fake: boolean): boolean {
    if(!isCreature(this.owner)){
      return false;
    }
    const spellCastInstance = new SpellCastInstance(this.owner, castTarget as GameObject, castSpell);
    if(!fake){
      const caster = this.owner;
      caster.abilityCasterLevel = undefined;
      spellCastInstance.onConjured = () => this.finishConjuring(caster, castSpell);
    }
    if(!castTarget){
      spellCastInstance.targetLocation.copy(this.targetPosition);
      spellCastInstance.projectileTarget.copy(this.targetPosition);
    }
    // ActionCombat param 9 may carry path type (sans instant bit)
    const pathParam = (this.getParameter<number>(9) || 0) & ~INSTANT_CAST_FLAG;
    if(pathParam > 0){
      spellCastInstance.projectilePathOverride = pathParam;
    }
    spellCastInstance.applySpellData({ fake });
    this.owner.area.attachSpellInstance(spellCastInstance);
    spellCastInstance.init();
    this.spellCastInstance = spellCastInstance;
    this.castStarted = true;
    return true;
  }

  /**
   * A placeable has no stance, Force points or range to mind: the power leaves
   * it at once. An instant cast is only for show.
   */
  private castFromPlaceable(owner: Placeable): ActionStatus {
    if(!owner.plot && owner.isDead()) return ActionStatus.ERROR;
    this.spell = new GameState.TalentSpell(this.getParameter<number>(0));
    if(!this.resolveTarget() || !this.spell) return ActionStatus.ERROR;

    const cast = new SpellCastInstance(owner, this.target as GameObject, this.spell);
    if(!this.target) cast.targetLocation.copy(this.targetPosition);
    const path = (this.getParameter<number>(9) || 0) & ~INSTANT_CAST_FLAG;
    if(path > 0) cast.projectilePathOverride = path;
    cast.applySpellData({ fake: this.isFake || this.isInstant });
    cast.conjureTime = 0;
    cast.castTime = 0;
    owner.area.attachSpellInstance(cast);
    cast.init();
    return ActionStatus.COMPLETE;
  }

  update(delta: number = 0): ActionStatus {
    if(isPlaceable(this.owner)){
      return this.castFromPlaceable(this.owner);
    }
    if(!isCreature(this.owner)){
      return ActionStatus.FAILED;
    }

    this.owner.endRoundScriptTimer = END_ROUND_SCRIPT_INTERVAL_MS;

    // : dead / debilitated → RemoveSpellActionFromRound + ERROR
    if(this.isCasterBlocked(this.owner)){
      return this.failCast(this.owner, ActionStatus.ERROR);
    }

    setMemberCombatMessage(this.owner, CombatMessage.Engaged);

    if(this.spellCastInstance){
      if(this.spellCastInstance.interrupted){
        this.spellCastInstance = undefined;
        this.owner.combatRound?.removeSpellActionFromRound();
        this.owner.combatRound?.processPendingCombatActions?.();
        this.castStarted = false;
        this.forceSpent = false;
        return ActionStatus.FAILED;
      }
      if(this.spellCastInstance.completed){
        if(this.catchThrown(this.owner, delta)) return ActionStatus.IN_PROGRESS;
        this.spellCastInstance = undefined;
        this.owner.combatRound?.removeSpellActionFromRound();
        this.owner.combatRound?.processPendingCombatActions?.();
        this.castStarted = false;
        this.forceSpent = false;
        return ActionStatus.COMPLETE;
      }
      if(this.spellCastInstance.conjuring){
        this.applyConjureAnim(this.owner, this.spellCastInstance.spell || this.spell);
      }else{
        this.applyCastAnim(this.owner, this.spellCastInstance.spell || this.spell);
      }
      this.faceCastTarget(this.owner);
      return ActionStatus.IN_PROGRESS;
    }

    if(!this.resolveTarget()){
      return this.failCast(this.owner, ActionStatus.FAILED);
    }

    if(this.isTargetInvalid()){
      return this.failCast(this.owner, ActionStatus.ERROR);
    }

    this.spell = new GameState.TalentSpell( this.getParameter<number>(0));
    if(!this.spell){
      return this.failCast(this.owner, ActionStatus.FAILED);
    }

    // GetSelfForcePowers / range P — rebind after resolve so a selected
    // party member never becomes MoveTo / GetSpellTargetObject.
    if(shouldBindSpellCastToCaster(this.spell, { isUserAction: this.isUserAction })){
      this.target = this.owner;
      this.targetPosition.copy(this.owner.position);
    }

    // force-item forbid/require masks
    if(this.failsForceItemMask(this.owner, this.spell)){
      return this.failCast(this.owner, ActionStatus.ERROR);
    }

    // known-spell gate (skipped for cheat / fake)
    const spellId = this.spell?.id ?? this.getParameter<number>(0);
    const known = this.isSpecialAbility
      ? !!this.owner.statsService.getReadySpecialAbility(spellId)
      : passesSpellKnownGate(this.owner, spellId);
    if(!this.isCheat && !this.isFake && !known){
      return this.failCast(this.owner, ActionStatus.FAILED);
    }

    // AddCastSpellActions visibility (non-party creatures)
    if(this.target && this.target !== this.owner && !this.isCheat && !this.isFake){
      const isPartyUI = !!(this.owner.isPartyMember?.() || this.owner.isPlayer || this.owner.isPM);
      const entry = this.owner.perceptionList?.find(
        (o) => o.object === this.target || o.objectId === this.target.id
      );
      if(!canTargetSpellCastByPerception(entry?.data, {
        isPartyOrPlayerUI: isPartyUI,
        isSelf: false,
      })){
        return this.failCast(this.owner, ActionStatus.FAILED);
      }
    }

    const rangeTarget = (this.target || { position: this.targetPosition }) as GameObject;
    if(!this.spell.inRange(rangeTarget, this.owner)){
      let actionMoveToTarget = new GameState.ActionFactory.ActionMoveToPoint(-1, this.groupId);
      actionMoveToTarget.setParameter(0, ActionParameterType.FLOAT, this.targetPosition.x);
      actionMoveToTarget.setParameter(1, ActionParameterType.FLOAT, this.targetPosition.y);
      actionMoveToTarget.setParameter(2, ActionParameterType.FLOAT, this.targetPosition.z);
      actionMoveToTarget.setParameter(3, ActionParameterType.DWORD, this.owner.area?.id ?? this.target?.area?.id ?? 0);
      actionMoveToTarget.setParameter(4, ActionParameterType.DWORD, this.target ? this.target.id : GameObjectConstant.OBJECT_INVALID);
      actionMoveToTarget.setParameter(5, ActionParameterType.INT, 1);
      actionMoveToTarget.setParameter(6, ActionParameterType.FLOAT, this.spell.getCastRange(this.owner, this.target) );
      actionMoveToTarget.setParameter(7, ActionParameterType.INT, 0);
      actionMoveToTarget.setParameter(8, ActionParameterType.FLOAT, 30.0);
      this.owner.actionQueue.addFront(actionMoveToTarget);
      noteCombatApproach(this.owner, this.targetPosition);

      return ActionStatus.IN_PROGRESS;
    }

    this.owner.force = 0;
    this.owner.speed = 0;

    this.faceCastTarget(this.owner);

    if(this.isFake){
      this.applyConjureAnim(this.owner, this.spell);

      if(!this.castStarted){
        if(!this.startSpellInstance(this.target, this.spell, true)){
          return this.failCast(this.owner, ActionStatus.FAILED);
        }
      }
      return ActionStatus.IN_PROGRESS;
    }

    if(!this.owner.combatRound){
      return ActionStatus.FAILED;
    }

    // Deaf / ArcaneSpellFailure: percent chance to fizzle the cast
    if(this.rollArcaneSpellFailure(this.owner)){
      return this.failCast(this.owner, ActionStatus.FAILED);
    }

    const combatRound = this.owner.combatRound;
    // Outside a fight, a power being used is not taken back by new orders.
    if(this.clearable) this.clearable = !!combatRound.engaged;
    if(combatRound.roundPaused && this.castStarted){
      // Switch to cast-phase anim once conjure elapses
      if(this.spellCastInstance && !this.spellCastInstance.conjuring){
        this.applyCastAnim(this.owner, this.spellCastInstance.spell || this.spell);
      }
      return ActionStatus.IN_PROGRESS;
    }

    // instant-cast bit path — 1500ms ATTACK anim, immediate SpellCastAndImpact
    if(this.isInstant){
      const castTarget = this.target;
      const castSpell = this.spell;
      if(!combatRound.roundStarted){
        combatRound.beginCombatRound();
      }
      this.applyHostileActivity(this.owner, castSpell);
      combatRound.setSpellCastRound(castSpell?.id ?? this.getParameter<number>(0) ?? -1, 0);
      this.pauseCasterAndPartner(this.owner, INSTANT_CAST_PAUSE_MS);
      if(combatRound.action){
        combatRound.action.animation = INSTANT_CAST_ANIM;
      }
      this.owner.setAnimationState(INSTANT_CAST_ANIM);
      if(!this.castStarted){
        if(!this.startSpellInstance(castTarget, castSpell, false)){
          return this.failCast(this.owner, ActionStatus.FAILED);
        }
        combatRound.actionsBegun++;
        // Zero conjure/cast so impact runs immediately (SpellCastAndImpact)
        if(this.spellCastInstance){
          this.spellCastInstance.conjureTime = 0;
          this.spellCastInstance.castTime = 0;
          this.spellCastInstance.update(0);
        }
      }
      if(this.spellCastInstance?.interrupted){
        return this.failCast(this.owner, ActionStatus.FAILED);
      }
      if(this.spellCastInstance?.completed){
        this.spellCastInstance = undefined;
        combatRound.removeSpellActionFromRound();
        combatRound.processPendingCombatActions?.();
        this.castStarted = false;
        this.forceSpent = false;
        return ActionStatus.COMPLETE;
      }
      return ActionStatus.IN_PROGRESS;
    }

    if(!combatRound.roundPaused) {
      const castTarget = this.target;
      const castSpell = this.spell;
      const pauseMs = this.spellPauseMs(castSpell);

      if(!combatRound.roundStarted){
        combatRound.beginCombatRound();
      }
      this.applyHostileActivity(this.owner, castSpell);
      combatRound.setSpellCastRound(castSpell?.id ?? this.getParameter<number>(0) ?? -1, 0);
      this.pauseCasterAndPartner(this.owner, pauseMs);

      this.applyConjureAnim(this.owner, castSpell);

      if(combatRound.roundStarted && !this.castStarted){
        if(!this.startSpellInstance(castTarget, castSpell, false)){
          return this.failCast(this.owner, ActionStatus.FAILED);
        }
        combatRound.actionsBegun++;
      }
    }

    return ActionStatus.IN_PROGRESS;
  }

}
