import { DiceType } from "@core/enums/combat/DiceType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { SignalEventType } from "@core/enums";
import { ModuleTriggerType } from "@core/enums/module/ModuleTriggerType";
import { ScriptHook } from "@core/enums/module/ScriptHook";
import { SkillType } from "@core/enums/nwscript/SkillType";
import { GameState } from "@engine/runtime/GameState";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { Dice } from "@core/utility/Dice";
import { SkillCheckName, SkillCheckResult } from "@engine/enums/engine/SkillCheck";

import { isDoor } from "@engine/module/guards/isDoor";
import { isPlaceable } from "@engine/module/guards/isPlaceable";
import { isTrigger } from "@engine/module/guards/isTrigger";

import { FeedbackMessageManager } from "@engine/managers/FeedbackMessageManager";
import { findKeyForLock, removeUsedKey } from "@engine/module/lockKey";
import { FEEDBACK_MINE_TRIGGERED } from "@engine/actions/minedObject";
import type { Trigger } from "@engine/module/Trigger";

export { signalTrapTriggered } from "@engine/actions/minedObject";

export enum MineSkillResult {
  SUCCESS = 0,
  FAIL = 1,
  FAIL_TRIGGER = 2,
  OWNED = 3,
}

/** Out of combat there is time to do it right: the best roll. */
const TAKE_TWENTY = 20;

/** A mine is this much harder to recover than to disarm. */
const RECOVER_DC_BONUS = 10;

/** Missing the DC by more than this sets the mine off. */
const DISARM_TRIGGER_MARGIN = 10;
const RECOVER_TRIGGER_MARGIN = 5;
const SET_TRIGGER_MARGIN = 10;

/** Spotting a trap: what searching adds, and what running costs in TSL. */
const SEARCH_BONUS = 10;
const RUN_PENALTY = 5;

/** Highest DC anyone can disarm. */
const MAX_DISARM_DC_KOTOR = 35;
const MAX_DISARM_DC_TSL = 65;

const isTSL = () => GameState.GameKey === GameEngineType.TSL;

/** TSL moves every mine DC with the game's difficulty: 5 less on easy, 5 more on difficult. */
export function difficultyMineDC(dc: number): number {
  let shift = 0;
  if(isTSL()){
    const difficulty = GameState.SWRuleSet?.currentDifficulty ?? 1;
    if(difficulty === 0) shift = -5;
    else if(difficulty === 2) shift = 5;
  }
  return Math.max(1, dc + shift);
}

/** Demolitions roll for a mine that is worked on: 20 out of combat, a d20 in combat. */
function demolitionsRoll(owner: Creature): number {
  return owner.combatData?.combatState ? Dice.roll(1, DiceType.d20) : TAKE_TWENTY;
}

/**
 * Resolve demolitions check against trap DC.
 * Disarm : DisarmDC, impossible above 35 (TSL 65), sets the mine off when missed by more than 10
 * Recover: DisarmDC + 10, sets the mine off when missed by more than 5
 * Flag : DisarmDC - 5 (flag-mine action)
 * Examine: DisarmDC - 7 (examine-mine action)
 */
export function resolveMineSkillCheck(
  owner: Creature,
  target: GameObject,
  options: { examine?: boolean; flag?: boolean; recover?: boolean } = {}
): { result: MineSkillResult; roll: number; skill: number; dc: number } {
  const skill = owner.getSkillLevel(SkillType.DEMOLITIONS) | 0;
  const looking = !!(options.flag || options.examine);
  const roll = demolitionsRoll(owner);

  let dc = 1;
  if(typeof (target as any).trapDisarmDC === 'number' && (target as any).trapDisarmDC > 0){
    dc = (target as any).trapDisarmDC | 0;
  }else if(typeof (target as any).disarmDC === 'number' && (target as any).disarmDC > 0){
    dc = (target as any).disarmDC | 0;
  }

  dc = difficultyMineDC(dc);
  if(options.recover){
    dc += RECOVER_DC_BONUS;
  }else if(options.flag){
    dc = Math.max(1, dc - 5);
  }else if(options.examine){
    dc = Math.max(1, dc - 7);
  }

  // Own / party-planted traps auto-succeed.
  const creatorId = (target as any).createdBy?.id ?? (target as any).creatorId;
  if(!looking && creatorId && creatorId === owner.id){
    return { result: MineSkillResult.OWNED, roll, skill, dc };
  }
  // Flagging and examining know only a mine on the ground the creature laid itself.
  if(looking && isTrigger(target) && target.trapCreator === owner){
    return { result: MineSkillResult.OWNED, roll, skill, dc };
  }
  if(!looking && (target as any).setByPlayerParty && owner.isPartyMember?.()){
    return { result: MineSkillResult.OWNED, roll, skill, dc };
  }

  const total = skill + roll;
  const maxDC = options.recover || looking ? Infinity : (isTSL() ? MAX_DISARM_DC_TSL : MAX_DISARM_DC_KOTOR);
  const margin = options.recover || looking ? RECOVER_TRIGGER_MARGIN : DISARM_TRIGGER_MARGIN;
  if(dc > maxDC || total < dc){
    if(total < dc - margin){
      return { result: MineSkillResult.FAIL_TRIGGER, roll, skill, dc };
    }
    return { result: MineSkillResult.FAIL, roll, skill, dc };
  }

  return { result: MineSkillResult.SUCCESS, roll, skill, dc };
}

/**
 * Spotting a trap: Awareness + d10 against its detect DC, 10 more while
 * searching and, in TSL, 5 less after moving at a run. A trap someone has flagged is plain to see.
 */
export function resolvePassiveMineDetect(
  owner: Creature,
  target: GameObject,
  options: { detectMode?: boolean } = {}
): { result: MineSkillResult; roll: number; skill: number; dc: number } {
  const skill = owner.getSkillLevel(SkillType.AWARENESS) | 0;
  let roll = Dice.roll(1, DiceType.d10);
  if(options.detectMode) roll += SEARCH_BONUS;
  if(isTSL() && owner.lastMoveRan) roll -= RUN_PENALTY;

  const dc = difficultyMineDC(target.trapDetectDC > 0 ? target.trapDetectDC | 0 : 1);
  const spotted = !!target.trapFlagged || skill + roll >= dc;
  return { result: spotted ? MineSkillResult.SUCCESS : MineSkillResult.FAIL, roll, skill, dc };
}

/**
 * Plant check (set-mine action): traps.2da SetDC vs Demolitions + 20 out of
 * combat, + d20 in combat. In TSL a door or placeable always counts as out of
 * combat. A roll that misses by more than 10 still plants but triggers the trap;
 * in K1 one on the ground just stays.
 */
export function resolveMineSetCheck(
  owner: Creature,
  trapSubType: number = 0,
  onObject: boolean = false
): { result: MineSkillResult; roll: number; skill: number; dc: number } {
  const trap = GameState.SWRuleSet.traps[trapSubType];
  let setDC = 1;
  if(trap){
    if(trap.setdc > 0){
      setDC = trap.setdc;
    }
  }
  setDC = difficultyMineDC(setDC);

  let skill = owner.getSkillLevel(SkillType.DEMOLITIONS) | 0;
  // KotOR adds +2 when base ranks (unmodified) exceed 4.
  if(!isTSL() && (owner.getSkillRank(SkillType.DEMOLITIONS, true) | 0) > 4){
    skill += 2;
  }

  const takesTwenty = !owner.combatData?.combatState || (isTSL() && onObject);
  const roll = takesTwenty ? TAKE_TWENTY : demolitionsRoll(owner);
  const total = skill + roll;
  if(total >= setDC){
    return { result: MineSkillResult.SUCCESS, roll, skill, dc: setDC };
  }
  if(!takesTwenty && total < setDC - SET_TRIGGER_MARGIN){
    return { result: MineSkillResult.FAIL_TRIGGER, roll, skill, dc: setDC };
  }
  return { result: MineSkillResult.FAIL, roll, skill, dc: setDC };
}

/**
 * Tells the player how a Demolitions check went. Out of combat a failure means
 * the skill is too low, as the best roll was already used.
 * @param target the mine, when the outcome floats over it
 */
export function reportMineCheck(
  owner: Creature,
  skillCheck: SkillCheckName,
  check: { result: MineSkillResult; roll: number; skill: number; dc: number },
  target?: GameObject
): void {
  const onObject = skillCheck === SkillCheckName.SET_MINE && !!target;
  const tookTwenty = !owner.combatData?.combatState || (isTSL() && onObject);
  const looking = skillCheck === SkillCheckName.FLAG_MINE || skillCheck === SkillCheckName.EXAMINE_MINE;
  const total = check.roll + check.skill;
  let result = SkillCheckResult.FAILURE;
  if(check.result === MineSkillResult.OWNED) result = SkillCheckResult.OWN_MINE;
  else if(check.result === MineSkillResult.SUCCESS) result = SkillCheckResult.SUCCESS;
  else if(tookTwenty && total < check.dc) result = SkillCheckResult.SKILL_TOO_LOW;
  else if(!looking && total < check.dc - 10) result = SkillCheckResult.SET_OFF;
  GameState.FeedbackMessageManager?.BroadcastSkillData?.({
    creature: owner,
    target,
    skillBroadcastId: skillCheck,
    rankName: SkillCheckName.DEMOLITIONS,
    roll: check.roll,
    rank: check.skill,
    dc: check.dc,
    autoFlag: tookTwenty ? 1 : 0,
    result,
  });
}

export function signalTrapDisarm(target: GameObject, disarmer: GameObject){
  if(target){
    target.lastDisarmedBy = disarmer;
  }
  const event = new GameState.GameEventFactory.EventSignalEvent();
  event.setCaller(disarmer);
  event.setObject(target);
  event.setDay(GameState.module.timeManager.pauseDay);
  event.setTime(GameState.module.timeManager.pauseTime);
  event.eventType = SignalEventType.OnDisarm;
  GameState.module.addEvent(event);
}

/**
 * TSL: a party member who deals with a mine earns the party experience by the
 * player's level, half as much again when the mine was 20 or more above it.
 * K1 gives none.
 */
export function awardMineExperience(owner: Creature, mineDC: number){
  if(!isTSL() || !owner.isPartyMember?.()) return;
  const level = GameState.PartyManager.Player?.getTotalClassLevel?.() | 0;
  GameState.PartyManager.GiveXP(level * (mineDC < level + 20 ? 10 : 15));
}

/**
 * Script SetTrapDisabled: the trap counts as disarmed by the calling object,
 * so its OnDisarm script runs. A mine on the ground is then gone.
 */
export function disableTrapForScript(target: GameObject, disarmer: GameObject){
  const isMine = isTrigger(target) && target.type == ModuleTriggerType.TRAP;
  if(!isMine && !((isDoor(target) || isPlaceable(target)) && target.trapFlag)) return;
  signalTrapDisarm(target, disarmer);
  if(!isMine) return;

  const when = GameState.module.timeManager.getFutureTimeFromSeconds(0.001);
  const event = new GameState.GameEventFactory.EventDestroyObject();
  event.setObject(target);
  event.setDay(when.pauseDay);
  event.setTime(when.pauseTime);
  GameState.module.addEvent(event);
}

/** A mine or trap the module marks as impossible to disarm or take away. */
export function isFixedMine(target: GameObject): boolean {
  const mined = isTrigger(target)
    ? target.type == ModuleTriggerType.TRAP
    : (isDoor(target) || isPlaceable(target)) && !!target.trapFlag;
  return mined && !target.trapDisarmable;
}

export function runTriggerOnDisarmScript(target: GameObject){
  if(!isTrigger(target)){
    return;
  }
  const instance = target.getScriptInstance?.(ScriptHook.TriggerOnDisarm);
  if(instance){
    instance.run(target);
  }
}

/**
 * A mine on the ground goes off for `creature`. Whoever carries the mine's key
 * disarms it instead. One that is not one-shot stays and can go off again.
 */
export function setOffGroundMine(mine: Trigger, creature: GameObject | undefined){
  const key = findKeyForLock(creature, mine.keyName);
  if(creature && key){
    if(mine.autoRemoveKey) removeUsedKey(creature, key);
    mine.lastDisarmedBy = creature;
    runTriggerOnDisarmScript(mine);
    if(mine.isDestroyable === false) mine.trapTriggered = false;
    else mine.shutDown();
    return;
  }
  mine.lastEnteringObject = creature as GameObject;
  if(creature && creature === GameState.PartyManager.party[0]){
    FeedbackMessageManager.SendFeedbackMessage(FEEDBACK_MINE_TRIGGERED);
  }
  for(const hook of [ScriptHook.TriggerOnTrapTriggered, ScriptHook.TriggerOnEnter]){
    const instance = mine.getScriptInstance(hook);
    if(!instance) continue;
    instance.enteringObject = creature as GameObject;
    instance.run(mine);
  }
  if(mine.trapOneShot === false) mine.trapTriggered = false;
  else mine.detonate();
}

export function markTrapDetected(target: GameObject, detector?: GameObject){
  if(isTrigger(target)){
    (target as any).detectTrap?.(detector);
    return;
  }
  if(detector){
    target.setTrapDetectedBy(detector);
  }else{
    target.trapDetected = true;
  }
}
