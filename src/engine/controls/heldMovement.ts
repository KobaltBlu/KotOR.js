import { ActionType } from "@core/enums/actions/ActionType";
import { clearAllCombatActions } from "@engine/combat/combatOrders";
import type { Creature } from "@engine/module/creature/Creature";

/** Seconds the movement input must be held before it cancels the character's orders. */
export const HELD_MOVEMENT_CANCEL_SECONDS = 0.3;

/**
 * Whether the creature has orders that held movement would cancel: a queued
 * action or a scheduled combat action. Unclearable actions (a running
 * conversation) and waits survive the cancel, so they don't count.
 */
export function hasCancellableOrders(creature: Creature): boolean {
  for(const action of creature.actionQueue ?? []){
    if(!action || action.type == ActionType.ActionWait) continue;
    if(typeof action.clearable === 'undefined' || action.clearable) return true;
  }
  return !!creature.combatRound?.scheduledActionList?.length;
}

/**
 * Movement input against queued orders, once per frame. A short tap is ignored
 * and the orders carry on; input held for HELD_MOVEMENT_CANCEL_SECONDS cancels
 * all of them (not only the walk), and the player takes over. A character that
 * can't be commanded keeps its orders.
 * @returns true while the movement input is to be ignored
 */
export function tickHeldMovement(creature: Creature, held: boolean, delta: number): boolean {
  const ctrl = creature.playerControl;
  if(!ctrl) return false;

  if(!held || !hasCancellableOrders(creature)){
    ctrl.holdTime = 0;
    return ctrl.inputIgnored = false;
  }

  ctrl.holdTime += delta;
  if(ctrl.holdTime < HELD_MOVEMENT_CANCEL_SECONDS || !creature.getCommadable()){
    return ctrl.inputIgnored = true;
  }

  // Clearing the orders also resets the movement axes; the input is still held.
  const { axisForward, axisRight, walking, driveFlags } = ctrl;
  if(creature.clientCombatMode || creature.combatData?.combatState || creature.combatRound?.scheduledActionList?.length){
    clearAllCombatActions(creature);
  }else{
    creature.clearAllActions(true);
  }
  Object.assign(ctrl, { axisForward, axisRight, walking, driveFlags, active: true, holdTime: 0 });
  // The cancelled walk may have moved the character already this frame, so the
  // player takes over on the next one.
  return ctrl.inputIgnored = true;
}
