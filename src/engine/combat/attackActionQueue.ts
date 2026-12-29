import { maxCleaveRange } from "@engine/combat/attackRange";
import {
  explainNearestEnemyMiss,
  getNearestEnemy,
} from "@engine/combat/nearestEnemy";
import { duelLog, duelWho } from "@engine/combat/duelDebug";
import { ensureCombatDispatcher } from "@engine/combat/combatDispatcher";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import { GameState } from "@engine/runtime/GameState";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";

import { isCreature } from "@engine/module/guards/isCreature";
import { isGameObject } from "@engine/module/guards/isGameObject";

/**
 * QueueAttackActions.
 *
 * end combat round passes forceNearest only when the combat-round sticky
 * (the round's attack target) died this end-round. Otherwise:
 * - non-empty schedule → keep queued actions (do not retarget)
 * - empty schedule + valid sticky → re-queue the same sticky target
 * - empty schedule + invalid sticky → GetNearestEnemy (MaxCleaveRange)
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file attackActionQueue.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export type QueueAttackActionsOptions = {
  /** Sticky target died during end-round cleanup (force nearest-enemy retarget). */
  forceNearest?: boolean;
  /** Who was just struck down: what it had seen is looked through first. */
  fallen?: GameObject;
};

function isDeadOrMissing(target: GameObject | undefined): boolean {
  if(!target){
    return true;
  }
  if(typeof (target as Creature).isDead === 'function'){
    return !!(target as Creature).isDead();
  }
  return false;
}

/**
 * Sticky validation for the non-spell QueueAttackActions path
 * (alive + hostile). Spell-round MaxCleaveRange gate is unused here.
 */
export function isValidCreateNewAttackSticky(
  creature: Creature,
  target: GameObject | undefined
): boolean {
  if(!creature || !target || target === creature){
    return false;
  }
  if(isDeadOrMissing(target)){
    return false;
  }
  if(typeof creature.isHostile === 'function'){
    return !!creature.isHostile(target);
  }
  if(typeof creature.getReputation === 'function'){
    return creature.getReputation(target) < 11;
  }
  return true;
}

function clearCombatModeNoEnemy(creature: Creature, maxRange: number): void {
  const round = creature.combatRound;
  duelLog(creature, 'create-new-attack:none', {
    maxRange,
    ...explainNearestEnemyMiss(creature, maxRange),
  });
  creature.clearCombatMode();
  if(round?.specialAttackList){
    round.specialAttackList.length = 0;
  }
  if(creature.animationState.index == ModuleCreatureAnimState.READY){
    creature.setAnimationState(ModuleCreatureAnimState.PAUSE);
  }
}

function applyNearestTarget(creature: Creature, next: GameObject): void {
  const round = creature.combatRound;
  creature.combatData.lastAttackTarget = next;
  creature.combatData.lastAttemptedAttackTarget = next;
  if(round){
    round.attackTarget = next;
    round.setAttackTarget(next);
  }
  // QueueAttackActions → SetLastTarget (client UI focus)
  if(
    creature === GameState.PartyManager.getCurrentPlayer?.() &&
    GameState.GameObjectManager?.showObject
  ){
    GameState.GameObjectManager.showObject(next, true, false);
  }
}

export function queueAttackActions(
  creature: Creature,
  options?: QueueAttackActionsOptions
): boolean {
  if(!creature || creature.isDead()){
    return false;
  }

  const round = creature.combatRound;
  if(!round){
    return false;
  }

  const forceNearest = !!options?.forceNearest;
  const scheduleEmpty = !round.scheduledActionList.length;
  const sticky = round.attackTarget;
  const stickyValid = isValidCreateNewAttackSticky(creature, sticky);

  // : (sticky INVALID || schedule non-empty) → only force nearest when
  // sticky INVALID && schedule empty. Valid sticky + empty → requeue sticky.
  // Non-empty schedule + !forceNearest → keep queue unchanged.
  let useNearest = forceNearest;
  let requeueSticky = false;

  if(!stickyValid){
    if(scheduleEmpty){
      useNearest = true;
    }
  }else if(scheduleEmpty){
    requeueSticky = true;
  }

  if(forceNearest){
    useNearest = true;
    requeueSticky = false;
  }

  if(!useNearest && !requeueSticky){
    duelLog(creature, 'create-new-attack:keep-queue', {
      sticky: duelWho(sticky),
      queued: round.scheduledActionList.length,
    });
    // Keep-queue leaves schedule intact — still need ActionCombat to drain it.
    ensureCombatDispatcher(creature);
    return false;
  }

  const maxRange = maxCleaveRange(creature);
  let next: GameObject | undefined = requeueSticky ? sticky : undefined;

  if(useNearest){
    if(isCreature(options?.fallen)){
      next = getNearestEnemy(creature, maxRange, { searcher: options.fallen });
    }
    next ??= getNearestEnemy(creature, maxRange);
    if(!next){
      clearCombatModeNoEnemy(creature, maxRange);
      return false;
    }
    duelLog(creature, 'create-new-attack:nearest', {
      target: duelWho(next),
      maxRange,
      forceNearest,
    });
    applyNearestTarget(creature, next);
  }else{
    duelLog(creature, 'create-new-attack:sticky', {
      target: duelWho(next),
      maxRange,
    });
  }

  if(
    !next ||
    !isGameObject(next)
  ){
    clearCombatModeNoEnemy(creature, maxRange);
    return false;
  }

  creature.attackCreature(next);
  if(creature.combatData.playerOrderedTarget === next){
    creature.combatData.playerOrderedTarget = undefined;
  }

  // AddAttackAction / QueueAttackActions: clear lastAttacker when
  // it equals the (re)queued target so hits cannot keep pulling focus.
  if(creature.combatData.lastAttacker === next){
    creature.combatData.lastAttacker = undefined;
  }
  return true;
}
