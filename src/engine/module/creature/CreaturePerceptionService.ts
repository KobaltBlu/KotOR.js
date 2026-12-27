import { Vector3 } from "@math";
import { GameEffectSetStateType } from '@core/enums/effects/GameEffectSetStateType';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { SkillType } from '@core/enums/nwscript/SkillType';
import { logStealthSpotted } from '@engine/combat/combatLog';
import { matchNextHeardString } from '@engine/combat/speakStringBroadcast';
import { Dice } from '@core/utility/Dice';
import { DiceType } from '@core/enums/combat/DiceType';
import {
  DETECT_FLAG_SEE_INVISIBLE,
  DETECT_FLAG_TRUE_SEEING,
  DETECT_FLAG_ULTRA_VISION,
  describeVersus,
  getDetectFlags,
} from '@engine/effects/effectBonuses';
import { maxAttackRange } from '@engine/combat/attackRange';
import { isStationaryAnimation } from '@engine/module/animation/animation2daFlag';
import { hasVisualLos } from '@engine/pathfinding/visualLos';
import { isCreatureBlind } from '@engine/effects/EffectBlindness';
import type { GameEffect } from '@engine/effects/GameEffect';
import type { EffectSanctuary } from '@engine/effects/EffectSanctuary';
import { getSanctuaryState, rollSanctuarySave } from '@engine/effects/sanctuary';
import { PerceptionMask } from '@engine/enums/engine/PerceptionMask';
import type { Creature } from '@engine/module/creature/Creature';
import type { GameObject } from '@engine/module/game-object/GameObject';
import {
  getDefaultRuntimeContext,
  type GameObjectRuntimeContext,
} from '@engine/runtime/context';

/** Seconds between looks at everyone nearby. The player's party is looked for all the time. */
const LOOK_INTERVAL = 4;
const PLAYER_LOOK_INTERVAL = 0.2;

/** Seconds from being noticed until the area's stealth experience drops. */
const STEALTH_LOSS_DELAY = 6;

/** TSL: how near an enemy has to be, in metres squared, to break a Mind Trick. */
const MIND_TRICK_BREAK_RANGE_SQ = 10;

/** How long a creature keeps its stealth and awareness dice before rolling again. */
const DETECTION_DICE_MS = 20000;

/** How high above the ground creatures look from, and what they look at. */
const EYE_HEIGHT = 1.5;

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
  private looked = false;
  /** Seconds until this creature noticing the player costs stealth experience (0 = not counting). */
  private stealthLossTimer = 0;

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

  /** Look at everyone again on the next update. */
  requestLook(){
    this.looked = false;
  }

  /**
   * Hearing is tracked apart from sight: a creature in plain view is heard too,
   * and one that has left earshot stops being heard. Walls only matter for a
   * creature in stealth.
   *
   * What is already in view stays as it was noticed, even when it enters
   * stealth, until it leaves sight; only then does it have to be found again.
   */
  private perceive(creature: Creature): boolean {
    const party = this.runtime.getParty?.() ?? [];
    if(party.includes(this.host) && party.includes(creature)){
      // Companions always know where one another are.
      if(!this.hasHeardObject(creature)) this.host.notifyPerceptionHeardObject(creature, true);
      return true;
    }

    const known = this.hasSeenObject(creature);
    const distance = this.host.position.distanceTo(creature.position);
    const sightRange = this.host.getPerceptionRangePrimary();
    const hearingRange = this.host.getPerceptionRangeSecondary();
    // TSL can have a creature noticed from any distance.
    const inSightRange = distance <= sightRange || !!creature.forceAlwaysUpdate;
    const inRange = inSightRange || distance <= hearingRange;
    // Whoever the player controls sees through walls, and never loses sight.
    const inView = this.host === this.runtime.getCurrentPlayer?.()
      ? known || inRange
      : inRange && this.host.hasLineOfSight(creature, Infinity, { ignorePerceptionRange: true, eyeHeight: EYE_HEIGHT });
    const invisible = isCreatureBlind(this.host) ||
      (creature.isStealthedOrInvisible() && this.host.isInvisibleToObserver(creature));
    this.noteUnseeable(creature, invisible);

    let seen: boolean;
    let heard = this.hasHeardObject(creature);
    if(known && inView){
      seen = !invisible;
    }else{
      seen = inView && !invisible && inSightRange && this.host.doSpotDetection(creature);
      heard = distance <= hearingRange && this.host.doListenDetection(creature, invisible);
    }
    if(heard !== this.hasHeardObject(creature)){
      this.host.notifyPerceptionHeardObject(creature, heard);
    }
    return seen;
  }

  /** Orders against someone already noticed are dropped when they turn invisible, or this creature goes blind. */
  private noteUnseeable(creature: Creature, unseeable: boolean){
    const entry = this.host.perceptionList?.find((o) => o.object === creature);
    if(!entry || !!(entry.data & PerceptionMask.UNSEEABLE) === unseeable) return;
    if(unseeable){
      entry.data |= PerceptionMask.UNSEEABLE;
      this.host.clearHostileActionsVersus(creature);
    }else{
      entry.data &= ~PerceptionMask.UNSEEABLE;
    }
  }

  /** Look at one creature: update what is known of it, and run what follows from noticing it. */
  private lookAt(creature: Creature){
    if(!creature || creature === this.host) return;
    const known = this.hasSeenObject(creature);
    const seen = !creature.isDead() && this.perceive(creature);
    if(seen !== known) this.host.notifyPerceptionSeenObject(creature, seen);
    if(creature.isDead()) return;

    if(seen && !known && (creature.isPC || creature === this.runtime.getCurrentPlayer?.())){
      this.stealthLossTimer = STEALTH_LOSS_DELAY;
    }
    if(this.isTSL() && (seen || this.hasHeardObject(creature))) this.breakMindTrick(creature);
  }

  /** TSL: a tricked guard or scrambled droid comes round when an enemy stands right by it. */
  private breakMindTrick(creature: Creature){
    const tricks = (this.host.effects ?? []).filter((effect) => effect?.type === GameEffectType.EffectSetState &&
      (effect.getInt(0) === GameEffectSetStateType.MIND_TRICK || effect.getInt(0) === GameEffectSetStateType.DROID_SCRAMBLE));
    if(!tricks.length || creature.stealthMode || !this.host.isHostile(creature)) return;
    if(this.host.position.distanceToSquared(creature.position) > MIND_TRICK_BREAK_RANGE_SQ) return;
    for(const effect of tricks) this.host.removeEffect(effect);
  }

  /** Attacking the player settles it: no need to wait out the delay. */
  hurryStealthLoss(){
    if(this.stealthLossTimer > 0) this.stealthLossTimer = Number.MIN_VALUE;
  }

  private updateStealthLoss(delta: number){
    if(this.stealthLossTimer <= 0) return;
    const area = this.host.area;
    if(!area?.stealthXPEnabled){
      this.stealthLossTimer = 0;
      return;
    }
    this.stealthLossTimer -= delta;
    if(this.stealthLossTimer > 0) return;
    this.stealthLossTimer = 0;
    area.loseStealthXP();
  }

  private hasHeardObject(object: GameObject): boolean {
    const entry = this.host.perceptionList?.find((o) => o.object === object);
    return !!(entry && (entry.data & PerceptionMask.HEARD));
  }

  updatePerceptionList(delta = 0){

    if(this.host.isDead())
      return true;

    if(!this.host.spawned || !getDefaultRuntimeContext().isReadyToProcessEvents()){
      return;
    }

    this.detectionDiceAge += delta * 1000;

    this.rollDetectionDice();
    this.updateStealthLoss(delta);

    const creatures = this.host.area?.creatures;
    if(!creatures){
      return;
    }

    const party = this.runtime.getParty?.() ?? [];
    const inParty = party.includes(this.host);
    this.host.perceptionTimer += delta;
    const lookAround = !this.looked ||
      this.host.perceptionTimer >= (this.host.isPC ? PLAYER_LOOK_INTERVAL : LOOK_INTERVAL);

    if(!inParty || lookAround){
      for(const member of [...party]) this.lookAt(member);
    }
    if(lookAround){
      this.looked = true;
      this.host.perceptionTimer = 0;
      for(const creature of [...creatures]){
        if(!party.includes(creature)) this.lookAt(creature);
      }
    }
  }

  hasNoticed(object: GameObject): boolean {
    return this.hasSeenObject(object) || this.hasHeardObject(object);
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

    // Either effect can be limited to viewers of one race or alignment.
    const { raceCount, race } = describeVersus(this.host);
    const alignment = this.host.getGoodEvil?.() ?? 50;
    const hidesFromHost = (effect: GameEffect) => {
      const onlyRace = effect.getInt(1) | 0;
      const onlyAlignment = effect.getInt(3) | 0;
      return (onlyRace === raceCount || onlyRace === race) && (onlyAlignment === 0 || onlyAlignment === alignment);
    };

    const effects = target.effects || [];
    for(let i = 0; i < effects.length; i++){
      const e = effects[i];
      if(e?.type !== GameEffectType.EffectInvisibility && e?.type !== GameEffectType.EffectSanctuary) continue;
      if(!hidesFromHost(e)) continue;

      if(e.type === GameEffectType.EffectInvisibility){
        const mode = e.getInt(0) || 1;
        // mode 2 (darkness): UltraVision / True Seeing pierce
        if(mode === 2) return !pierceDark;
        return !((mode === 1 || mode === 4) && seeInvis);
      }

      if(e.type === GameEffectType.EffectSanctuary){
        const hostile = typeof this.host.isHostile === 'function'
          ? this.host.isHostile(target)
          : (this.host.factionId !== target.factionId);
        if(!hostile) continue;
        const state = getSanctuaryState(this.host, target);
        if(state === 'hidden') return true;
        if(!state && !rollSanctuarySave(this.host, target, (e as EffectSanctuary).getWillDC())) return true;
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

    const roll = this.detectionDice.spot;
    const hideRoll = target.getHideDice().hideFromSight;
    let score = this.getSearchScore(roll, target) - hideRank - hideRoll;

    // Only the player's own character is harder to spot from behind.
    const player = this.runtime.getCurrentPlayer?.();
    const behind = target === player && this.host !== player ? this.getBehindModifier(target) : 0;
    const distFactor = this.host.position.distanceTo(target.position) / 3;
    const distance = distFactor > 2 ? -Math.trunc(distFactor - 2) : 0;
    score += behind + distance;
    if(score < 1) return false;

    logStealthSpotted(this.host, target, {
      roll, hideRoll, behind, distance,
      awareness: this.getSearchRank(),
      stealth: hideRank,
      standingStill: this.isStandingStill(this.host) ? 5 : 0,
      targetStandingStill: this.isStandingStill(target) ? 5 : 0,
      combat: this.host.combatData?.combatState ? -10 : 0,
    });
    return true;
  }

  /**
   * Can this creature hear one in stealth? An unseen (invisible) creature is
   * only heard within weapon reach, and one under a sanctuary not at all.
   */
  doListenDetection(target: Creature, invisible = false): boolean {
    if(!target) return false;
    if(target.hasEffect?.(GameEffectType.EffectSilence)) return false;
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
    let score = die + this.getSearchRank();
    if(this.host.combatData?.combatState) score -= 10;
    if(this.isStandingStill(target)) score -= 5;
    if(this.isStandingStill(this.host)) score += 5;
    if(this.isTSL() && this.host.lastMoveRan) score -= 5;
    return score;
  }

  /** Awareness counts for half while not searching. */
  private getSearchRank(): number {
    const awareness = this.host.getSkillLevel?.(SkillType.AWARENESS) || 0;
    return this.host.detectMode ? awareness : Math.trunc(awareness / 2);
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
   * When only one side is met, both games measure from the middle of the map.
   */
  private getWallModifier(target: Creature): number {
    const area = this.host.area;
    if(!area) return 0;
    const near = new Vector3();
    const far = new Vector3();
    hasVisualLos(area, this.host.position, target.position, {
      ignoreSource: this.host, ignoreObject: target, hitPoint: near,
    });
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
