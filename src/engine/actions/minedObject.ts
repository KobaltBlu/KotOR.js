import { ScriptHook, SignalEventType, SkillType } from "@core/enums";
import { CombatActionType } from "@core/enums/combat/CombatActionType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { hasImmunityType } from "@engine/effects/hasteSlow";
import { FeedbackMessageManager } from "@engine/managers/FeedbackMessageManager";
import { GameState } from "@engine/runtime/GameState";
import { tlkText, formatTlkWithCustoms } from "@engine/world/tlkTokens";
import type { Creature } from "@engine/module/creature/Creature";
import type { Door } from "@engine/module/door/Door";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Placeable } from "@engine/module/Placeable";

import { isCreature } from "@engine/module/guards/isCreature";
import { isDoor } from "@engine/module/guards/isDoor";
import { isPlaceable } from "@engine/module/guards/isPlaceable";
import { isTrigger } from "@engine/module/guards/isTrigger";

/**
 * Mines on doors and placeables.
 *
 * Both games: someone the object is not friendly to sets the mine off by
 * opening, using, unlocking or attacking the object.
 * TSL: a mine the player sets on a door or placeable is also a breaching
 * charge. Three seconds after it is set it goes off against the lock.
 *
 * @file minedObject.ts
 */

/** Seconds from setting a TSL breaching mine to the blast. */
export const BLAST_FUSE_SECONDS = 3;
/** Seconds from a blast that beats a door's lock to the door opening. */
export const BLAST_OPEN_SECONDS = 1;
/** An attack from further away than this doesn't set the mine off. */
const ATTACK_TRIGGER_RANGE = 4;
/** Reputation from which the object counts as friendly. */
const FRIENDLY_REPUTATION = 90;
const IMMUNITY_TRAP = 5;
const FEEDBACK_MINE_TRIGGERED = 0x52;
const TLK_BLAST_FAILED = 128533;
const TLK_BLAST_SUCCEEDED = 128534;
const TLK_BLAST_ATTEMPT = 128535;

/**
 * Integer slots of a mine event, as saved in both games' event queue. An
 * event with none set goes off only for someone the object is not friendly to.
 */
enum MineEventInt {
  /** Goes off whoever caused it. */
  FORCED = 0,
  /** Runs the mine's script even when BLAST_LOCK is set. */
  RUN_SCRIPT = 1,
  /** Blasts the lock instead of running the mine's script. */
  BLAST_LOCK = 2,
  /** Lock blasting bonus of the mine's grade. */
  STRENGTH = 3,
  /** The lock was beaten: open the door. */
  OPEN_DOOR = 4,
}

type MinedObject = Door | Placeable;

function isMinedObject(object: unknown): object is MinedObject {
  return isDoor(object as GameObject) || isPlaceable(object as GameObject);
}

function queueMineEvent(target: GameObject, causedBy: GameObject, ints: number[] = [], delaySeconds: number = 0){
  const timeManager = GameState.module.timeManager;
  const when = delaySeconds > 0 ? timeManager.getFutureTimeFromSeconds(delaySeconds) : timeManager;
  const event = new GameState.GameEventFactory.EventSignalEvent();
  event.setCaller(causedBy);
  event.setObject(target);
  event.setDay(when.pauseDay);
  event.setTime(when.pauseTime);
  event.eventType = SignalEventType.OnTrapTriggered;
  event.ints = ints;
  GameState.module.addEvent(event);
}

/** Set a mine off no matter who caused it (a badly failed set, disarm or recover). */
export function signalTrapTriggered(target: GameObject, triggerer: GameObject){
  if(isTrigger(target)){
    (target as any).trapTriggered = true;
  }
  queueMineEvent(target, triggerer, [1]);
}

/** Lock blasting bonus for a mine, by its traps.2da row (TSL). */
export function getMineBlastStrength(trapType: number): number {
  switch(trapType){
    case 4: case 7: case 15:
      return 3;
    case 5: case 8: case 16: case 19: case 21: case 25:
      return 9;
    case 20: case 22: case 26:
      return 12;
    default:
      return 0;
  }
}

/** Light the fuse of a mine just set on a door or placeable. TSL only. */
export function startMineFuse(target: GameObject, setter: Creature, trapType: number){
  if(GameState.GameKey !== GameEngineType.TSL || !isMinedObject(target)) return;
  queueMineEvent(target, setter, [1, 0, 1, getMineBlastStrength(trapType), 0], BLAST_FUSE_SECONDS);
}

/** True when this creature would set off the mine by touching the object. */
export function setsOffMine(target: GameObject, creature: GameObject): boolean {
  if(!isMinedObject(target) || !target.trapFlag || !isCreature(creature)) return false;
  if(target.getReputation(creature) >= FRIENDLY_REPUTATION) return false;
  const creatureFaction = creature.isPartyMember() ? 0 : creature.faction?.id;
  return target.faction?.id !== creatureFaction;
}

/**
 * Someone opens, uses or unlocks the object. When that sets a mine off, the
 * mine is all that happens: returns true and the caller ends its action.
 */
export function setOffMineByUse(target: GameObject, user: GameObject): boolean {
  if(!setsOffMine(target, user)) return false;
  queueMineEvent(target, user);
  return true;
}

/** Someone attacks the object. */
export function setOffMineByAttack(target: GameObject, attackType: CombatActionType){
  if(!target.trapFlag) return;
  if(attackType == CombatActionType.CAST_SPELL || attackType == CombatActionType.ITEM_CAST_SPELL) return;
  const attacker = target.combatData.lastAttacker;
  if(!isCreature(attacker)) return;
  if(attacker.position.distanceTo(target.position) > ATTACK_TRIGGER_RANGE) return;
  queueMineEvent(target, attacker);
}

/** A mine event comes due on a door or placeable. */
export function runMineEvent(target: MinedObject, causedBy: GameObject | undefined, ints: number[]){
  if(ints[MineEventInt.OPEN_DOOR]){
    if(isDoor(target)){
      target.setLocked(false);
      if(!target.isOpen()) target.openDoor(target);
    }
    return;
  }
  if(!target.trapFlag) return;

  if(ints[MineEventInt.BLAST_LOCK] && !ints[MineEventInt.RUN_SCRIPT]){
    blastLock(target, causedBy, ints[MineEventInt.STRENGTH] | 0);
    return;
  }

  if(isCreature(causedBy) && hasImmunityType(causedBy, IMMUNITY_TRAP)) return;
  if(!ints[MineEventInt.FORCED] && !setsOffMine(target, causedBy)) return;

  if(isCreature(causedBy)){
    FeedbackMessageManager.SendFeedbackMessage(FEEDBACK_MINE_TRIGGERED);
  }
  const instance = target.getScriptInstance(
    isDoor(target) ? ScriptHook.DoorOnTrapTriggered : ScriptHook.PlaceableOnTrapTriggered
  );
  if(instance){
    instance.enteringObject = causedBy;
    instance.run(target);
  }
  if(target.trapOneShot){
    target.trapFlag = false;
  }
  removeMine(target);
}

/** Schedule trap destruction: destroy event now, 2 ms wait, then the fade. */
export function fadeDestroyTrap(target: GameObject){
  target.setFadeOutTime(0.002);
  target.setDelayUntilDestroy(0);
  target.setWillDestroy(true);
}

/** A door's or placeable's mine has been disarmed: it can no longer go off. */
export function disarmMinedObject(target: MinedObject){
  if(!target.trapFlag) return;
  target.trapFlag = false;
  const mine = target.linkedToObject;
  target.linkedToObject = undefined;
  if(isTrigger(mine)) fadeDestroyTrap(mine);
  target.getScriptInstance(
    isDoor(target) ? ScriptHook.DoorOnDisarm : ScriptHook.PlaceableOnDisarm
  )?.run(target);
}

/** Blast roll against the lock. The mine is spent whether or not it gives. */
function blastLock(target: MinedObject, causedBy: GameObject | undefined, strength: number){
  const setter = isCreature(causedBy) ? causedBy : undefined;
  const skill = setter ? setter.getSkillLevel(SkillType.DEMOLITIONS) | 0 : 0;
  // Demolitions hardly counts against a placeable's lock: one point per 20 ranks.
  const total = 20 + Math.trunc(skill / (isDoor(target) ? 2 : 20)) + strength;
  const dc = getLockBlastDC(target);
  const succeeded = total >= dc;

  target.trapFlag = false;
  if(isDoor(target)){
    if(succeeded){
      // The door stays locked until it swings open.
      queueMineEvent(target, causedBy, [0, 0, 0, 0, 1], BLAST_OPEN_SECONDS);
      target.lastUnlockedBy = causedBy;
      target.getScriptInstance(ScriptHook.DoorOnUnlock)?.run(target);
    }
    FeedbackMessageManager.AddMessage(formatTlkWithCustoms(TLK_BLAST_ATTEMPT, [
      '',
      tlkText(succeeded ? TLK_BLAST_SUCCEEDED : TLK_BLAST_FAILED),
      String(total), '20', String(skill), String(strength), String(dc),
    ]));
  }else{
    if(succeeded) target.unlock(causedBy);
    FeedbackMessageManager.SendFeedbackMessage(FEEDBACK_MINE_TRIGGERED);
  }
  removeMine(target);
}

/** OpenLockDiff value meaning "use OpenLockDC as it is". */
const LOCK_DIFFICULTY_CUSTOM = 4;
const LOCK_DIFFICULTY_VERY_HARD = 3;

/** DC a breaching mine has to beat, moved by the game's difficulty setting. */
export function getLockBlastDC(target: MinedObject): number {
  const setting = GameState.SWRuleSet?.currentDifficulty ?? 1;
  const shift = setting === 0 ? -5 : setting === 2 ? 5 : 0;
  const lockDifficulty = target.openLockDiff ?? LOCK_DIFFICULTY_CUSTOM;
  if(lockDifficulty === LOCK_DIFFICULTY_CUSTOM){
    return Math.max(0, (target.openLockDC | 0) + shift);
  }
  // Only the hardest preset scales with the player; the rest are a flat 21.
  const level = GameState.PartyManager.getCurrentPlayer()?.getTotalClassLevel() ?? 1;
  const scaled = lockDifficulty === LOCK_DIFFICULTY_VERY_HARD ? level + 7 : 0;
  return Math.max(0, 21 + shift + scaled + (target.openLockDiffMod | 0));
}

/** Blow up the mine shown on the object. */
function removeMine(target: MinedObject){
  const mine = target.linkedToObject;
  target.linkedToObject = undefined;
  if(isTrigger(mine)) mine.detonate();
}
