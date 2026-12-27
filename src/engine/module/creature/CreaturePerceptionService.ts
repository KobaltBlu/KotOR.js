import { Vector3 } from "@math";
import { AutoPauseState } from '@engine/enums/engine/AutoPauseState';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { ModuleTriggerType } from '@core/enums/module/ModuleTriggerType';
import { SkillType } from '@core/enums/nwscript/SkillType';
import { MineSkillResult, resolvePassiveMineDetect } from '@engine/actions/mineSkill';
import { matchNextHeardString } from '@engine/combat/speakStringBroadcast';
import { Dice } from '@core/utility/Dice';
import { DiceType } from '@core/enums/combat/DiceType';
import {
  DETECT_FLAG_SEE_INVISIBLE,
  DETECT_FLAG_TRUE_SEEING,
  DETECT_FLAG_ULTRA_VISION,
  getDetectFlags,
} from '@engine/effects/effectBonuses';
import { maxAttackRange } from '@engine/combat/attackRange';
import { isStationaryAnimation } from '@engine/module/animation/animation2daFlag';
import { ModuleCreatureAnimState } from '@core/enums/module/ModuleCreatureAnimState';
import { hasVisualLos } from '@engine/pathfinding/visualLos';
import { isCreatureBlind } from '@engine/effects/EffectBlindness';
import type { EffectSanctuary } from '@engine/effects/EffectSanctuary';
import { PerceptionMask } from '@engine/enums/engine/PerceptionMask';
import { GameState } from '@engine/runtime/GameState';
import type { Creature } from '@engine/module/creature/Creature';
import type { GameObject } from '@engine/module/game-object/GameObject';
import {
  getDefaultRuntimeContext,
  type GameObjectRuntimeContext,
} from '@engine/runtime/context';

/** How long a creature keeps its stealth and awareness dice before rolling again. */
const DETECTION_DICE_MS = 20000;

/** An area with either bit set is indoors, where one wall muffles as much as any. */
const AREA_ENCLOSED = 0x1 | 0x2;

/** Listen modifier by the size of the hidden creature (creaturesize.2da rows). */
const LISTEN_SIZE_MODIFIER: Readonly<Record<number, number>> = { 1: -8, 2: -4, 4: 4, 5: 8 };

export class CreaturePerceptionService {
  /**
   * The dice this creature hides and searches with. Sight and hearing use
   * their own, and each is kept for 20 seconds rather than rolled per check.
   */
  private readonly detectionDice = {
    hideFromSight: Dice.roll(1, DiceType.d10),
    hideFromHearing: Dice.roll(1, DiceType.d10),
    spot: Dice.roll(1, DiceType.d10),
    listen: Dice.roll(1, DiceType.d10),
  };
  private detectionDiceAge = DETECTION_DICE_MS;

  constructor(
    private readonly host: Creature,
    private readonly runtime: GameObjectRuntimeContext = getDefaultRuntimeContext(),
  ) {}

  updateListeningPatterns(){
    matchNextHeardString(this.host);
  }

  private rollDetectionDice(){
    if(this.detectionDiceAge < DETECTION_DICE_MS) return;
    this.detectionDiceAge = 0;
    const dice = this.detectionDice;
    if(this.host.stealthMode){
      dice.hideFromSight = Dice.roll(1, DiceType.d10) + 10;
      dice.hideFromHearing = Dice.roll(1, DiceType.d10) + 10;
    }
    const die = this.host.detectMode ? DiceType.d20 : DiceType.d10;
    dice.spot = Dice.roll(1, die);
    dice.listen = Dice.roll(1, die);
  }

  /** The dice this creature is hiding with, for the creature looking for it. */
  getHideDice(){
    return this.detectionDice;
  }

  /**
   * Hearing is tracked apart from sight: a creature in plain view is heard too,
   * and one that has left earshot stops being heard. Walls only matter for a
   * creature in stealth.
   *
   * A creature already in view stays seen when it enters stealth, until it
   * leaves sight; only then does it have to be spotted again.
   */
  private perceive(creature: Creature): boolean {
    const distance = this.host.position.distanceTo(creature.position);
    const inView = distance < this.host.getPerceptionRangePrimary() && this.host.hasLineOfSight(creature);
    const inEarshot = distance < this.host.getPerceptionRangeSecondary();
    let seen = inView;
    let heard = inEarshot;
    if(creature.isStealthedOrInvisible()){
      const invisible = this.host.isInvisibleToObserver(creature);
      if(!inView || invisible || !this.hasSeenObject(creature)){
        seen = inView && !invisible && this.host.doSpotDetection(creature);
        heard = inEarshot && this.host.doListenDetection(creature, invisible);
      }
    }
    if(heard || this.hasHeardObject(creature)){
      this.host.notifyPerceptionHeardObject(creature, heard);
    }
    return seen;
  }

  private hasHeardObject(object: GameObject): boolean {
    const entry = this.host.perceptionList?.find((o) => o.object === object);
    return !!(entry && (entry.data & PerceptionMask.HEARD));
  }

  updatePerceptionList(delta = 0){

    if(this.host.isDead())
      return true;

    if(this.host.room){
      if(!this.host.room.model?.userData?.visActive){
        return;
      }
    }

    if(!this.host.spawned || !getDefaultRuntimeContext().isReadyToProcessEvents()){
      return;
    }

    this.detectionDiceAge += delta * 1000;

    if(this.host.perceptionTimer < 3){
      this.host.perceptionTimer += 1 * delta;
      return;
    }

    this.host.perceptionTimer = 0;
    this.rollDetectionDice();

    //Check modules creatures
    const creatures = this.host.area?.creatures;
    if(!creatures){
      return;
    }
    let creatureLen = creatures.length;
    for(let i = 0; i < creatureLen; i++ ){
      let creature = creatures[i];
      //creature cannot perceive itself
      if(this.host == creature){
        continue;
      }

      if(creature.isDead()){
        this.host.notifyPerceptionSeenObject(creature, false);
        continue;
      }

      if(this.perceive(creature)){
        if((this.runtime.getParty?.() ?? []).indexOf(this.host) == -1){
          if(this.host.isHostile(creature)){
            this.host.resetExcitedDuration();
          }
        }
        this.host.notifyPerceptionSeenObject(creature, true);
      }else{
        this.host.notifyPerceptionSeenObject(creature, false);
      }
    }

    //Check party creatures
    let partyLen = (this.runtime.getParty?.() ?? []).length;
    for(let i = 0; i < partyLen; i++ ){
      let creature = (this.runtime.getParty?.() ?? [])[i];
      //creature cannot perceive itself
      if(this.host == creature){
        continue;
      }

      if(creature.isDead()){
        this.host.notifyPerceptionSeenObject(creature, false);
        continue;
      }

      if(this.perceive(creature)){
        if((this.runtime.getParty?.() ?? []).indexOf(this.host) == -1){
          if(this.host.isHostile(creature)){
            this.host.resetExcitedDuration();
          }

          this.host.notifyPerceptionSeenObject(creature, true);
        }
      }else{
        this.host.notifyPerceptionSeenObject(creature, false);
      }
    }

    // Passive trap detect — UpdateMineCheck:
    // Awareness + d10 (or d10+10) vs DetectDC; not ActionFlagMine.
    const detectMode = !!this.host.detectMode;
    const range = detectMode ? 20.0 : 3.0;
    for(let i = 0, triglen = this.host.area.triggers.length; i < triglen; i++){
      const trig = this.host.area.triggers[i];
      if(trig.type != ModuleTriggerType.TRAP){ continue; }
      if(trig.trapDetected){ continue; }
      if(!trig.trapDetectable && !(trig.setByPlayerParty && this.host.isPartyMember())){ continue; }

      const distance = this.host.position.distanceTo(trig.position);
      if(distance > range){ continue; }

      if(trig.setByPlayerParty && this.host.isPartyMember()){
        trig.detectTrap(this.host);
        continue;
      }

      // Hostile / non-friendly traps only (reputation < 90).
      if(typeof (this.host as any).isHostile === 'function' && !this.host.isHostile(trig as any)){
        continue;
      }

      const check = resolvePassiveMineDetect(this.host, trig, { detectMode });
      if(check.result === MineSkillResult.SUCCESS || check.result === MineSkillResult.OWNED){
        trig.detectTrap(this.host);
        if(
          this.host == this.runtime.getCurrentPlayer?.() &&
          check.result === MineSkillResult.SUCCESS
        ){
          GameState.AutoPauseManager.SignalAutoPauseEvent(AutoPauseState.MineSighted);
        }
      }
    }

  }

  hasSeenObject(object: GameObject): boolean {
    if(!object || object === this.host) return true;
    const entry = this.host.perceptionList?.find(
      (o) => o.object === object || o.objectId === object.id
    );
    return !!(entry && (entry.data & PerceptionMask.SEEN));
  }

  isStealthedOrInvisible(): boolean {
    if(this.host.stealthMode) return true;
    if(this.host.hasEffect?.(GameEffectType.EffectInvisibility)) return true;
    if(this.host.hasEffect?.(GameEffectType.EffectSanctuary)) return true;
    return false;
  }

  isInvisibleToObserver(target: Creature): boolean {
    if(!target || this.host === target) return false;

    const detect = getDetectFlags(this.host);
    if(detect & DETECT_FLAG_TRUE_SEEING){
      return false;
    }
    const seeInvis = !!(detect & DETECT_FLAG_SEE_INVISIBLE);
    const pierceDark = !!(detect & (DETECT_FLAG_ULTRA_VISION | DETECT_FLAG_TRUE_SEEING));

    const effects = target.effects || [];
    for(let i = 0; i < effects.length; i++){
      const e = effects[i];
      if(!e) continue;

      if(e.type === GameEffectType.EffectInvisibility){
        const mode = e.getInt(0) || 1;
        // mode 2 (darkness): UltraVision / True Seeing pierce
        if(mode === 2){
          if(!pierceDark) return true;
        }else if(mode === 1 || mode === 4){
          if(!seeInvis) return true;
        }else if(!seeInvis){
          return true;
        }
      }

      if(e.type === GameEffectType.EffectSanctuary){
        const hostile = typeof this.host.isHostile === 'function'
          ? this.host.isHostile(target)
          : (this.host.factionId !== target.factionId);
        if(!hostile) continue;
        const dc = (e as EffectSanctuary).getWillDC?.() || e.getInt(4) || 0;
        if(dc <= 0 || !this.host.willSave(dc, 0, target)){
          return true;
        }
      }
    }

    return false;
  }

  doSpotDetection(target: Creature): boolean {
    if(!target) return false;
    // DoSpotDetection: GetBlind observer fails spot
    if(isCreatureBlind(this.host)){
      return false;
    }
    if(!target.isStealthedOrInvisible()) return true;

    const hideRank = target.getSkillLevel?.(SkillType.STEALTH) || 0;
    if(hideRank === 0 || !target.stealthMode){
      return true;
    }

    let score = this.getSearchScore(this.detectionDice.spot, target)
      - hideRank - target.getHideDice().hideFromSight;

    // Only the player's own character is harder to spot from behind.
    const player = this.runtime.getCurrentPlayer?.();
    if(target === player && this.host !== player){
      score += this.getBehindModifier(target);
    }

    const distFactor = this.host.position.distanceTo(target.position) / 3;
    if(distFactor > 2){
      score -= Math.trunc(distFactor - 2);
    }

    return score >= 1;
  }

  /**
   * Can this creature hear one in stealth? An unseen (invisible) creature is
   * only heard within weapon reach, and one under a sanctuary not at all.
   */
  doListenDetection(target: Creature, invisible = false): boolean {
    if(!target) return false;
    const distance = this.host.position.distanceTo(target.position);
    if(invisible){
      if(target.hasEffect?.(GameEffectType.EffectSanctuary)) return false;
      if(distance > maxAttackRange(this.host, target)) return false;
    }
    if(!target.isStealthedOrInvisible()) return true;

    const hideRank = target.getSkillLevel?.(SkillType.STEALTH) || 0;
    if(hideRank === 0 || !target.stealthMode) return true;

    const score = this.getSearchScore(this.detectionDice.listen, target)
      - hideRank - target.getHideDice().hideFromHearing
      + (this.host.area?.modListenCheck || 0)
      + this.getWallModifier(target)
      - Math.trunc(distance / 3)
      + (LISTEN_SIZE_MODIFIER[target.getAppearance?.()?.sizecategory ?? 3] ?? 0);
    return score >= 1;
  }

  /** The part of a spot or listen check that both share. */
  private getSearchScore(die: number, target: Creature): number {
    const awareness = this.host.getSkillLevel?.(SkillType.AWARENESS) || 0;
    let score = die + (this.host.detectMode ? awareness : Math.trunc(awareness / 2));
    if(this.host.combatData?.combatState) score -= 10;
    if(this.isStandingStill(target)) score -= 5;
    if(this.isStandingStill(this.host)) score += 5;
    if(this.isTSL() && this.host.animationState?.index === ModuleCreatureAnimState.RUNNING) score -= 5;
    return score;
  }

  private isStandingStill(creature: Creature): boolean {
    return isStationaryAnimation(creature.animationState?.animation);
  }

  /** K1: -5 in the rear quarter. TSL: -10 within the creature's own blind spot. */
  private getBehindModifier(target: Creature): number {
    const facing = this.host.getFacingVector?.();
    if(!facing) return 0;
    const toTarget = target.position.clone().sub(this.host.position);
    if(toTarget.lengthSq() <= 0) return 0;
    const dot = toTarget.normalize().dot(facing.clone().normalize());
    if(!this.isTSL()) return dot <= -0.707 ? -5 : 0;
    const angle = Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / Math.PI;
    return angle >= Math.max(0, 180 - this.host.blindSpot / 2) ? -10 : 0;
  }

  /**
   * What is in the way muffles sound: -2 indoors, or -5 for each whole metre
   * of it outdoors, measured between the points where it is met from each side.
   */
  private getWallModifier(target: Creature): number {
    const area = this.host.area;
    if(!area) return 0;
    const near = new Vector3();
    const far = new Vector3();
    const clear = hasVisualLos(area, this.host.position, target.position, {
      ignoreSource: this.host, ignoreObject: target, hitPoint: near,
    });
    if(clear) return 0;
    hasVisualLos(area, target.position, this.host.position, {
      ignoreSource: target, ignoreObject: this.host, hitPoint: far,
    });
    const thickness = near.distanceTo(far);
    if(thickness <= 0) return 0;
    return (area.flags & AREA_ENCLOSED) ? -2 : -5 * Math.trunc(thickness);
  }

  private isTSL(): boolean {
    return getDefaultRuntimeContext().getGameKey?.() === 'k2';
  }

  /** Could this creature notice the target right now, by sight or by ear? */
  doStealthDetection(target: Creature): boolean {
    const invisible = this.host.isInvisibleToObserver(target);
    return (!invisible && this.host.doSpotDetection(target)) || this.host.doListenDetection(target, invisible);
  }
}
