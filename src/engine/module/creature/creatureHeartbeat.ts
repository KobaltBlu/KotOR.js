import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameEffectSetStateType } from "@core/enums/effects/GameEffectSetStateType";
import { getActiveSetStateType } from "@engine/effects/setStateEffect";
import type { Creature } from "@engine/module/creature/Creature";
import { GameState } from "@engine/runtime/GameState";

/** A creature's next heartbeat comes 3 to 4.2 seconds after the last, picked anew each time. */
export const HEARTBEAT_MIN_MS = 3000;
export const HEARTBEAT_SPREAD_MS = 1200;

/** A state no script command can set, but which has a script of its own. */
const SET_STATE_STATIC = 11;

export function rollHeartbeatInterval(random: () => number = Math.random): number {
  return HEARTBEAT_MIN_MS + Math.floor(random() * HEARTBEAT_SPREAD_MS);
}

/** Start the wait for the next heartbeat from now. */
export function resetHeartbeatTimer(creature: Creature): void {
  creature._aiHeartbeatElapsedMs = 0;
  creature.heartbeatIntervalMs = rollHeartbeatInterval();
  creature.heartbeatDue = false;
}

function isConfusedState(state: number): boolean {
  return state === GameEffectSetStateType.CONFUSED
    || (GameState.GameKey === GameEngineType.TSL && state === GameEffectSetStateType.DROID_CONFUSED);
}

/** Row of statescripts.2da that drives a creature in this state, or -1. */
export function stateScriptRow(state: number): number {
  if(isConfusedState(state)) return 3;
  if(state === GameEffectSetStateType.FRIGHTENED) return 2;
  if(state === SET_STATE_STATIC) return 1;
  return -1;
}

function runStateScript(creature: Creature, row: number): void {
  const table = GameState.TwoDAManager.datatables.get('statescripts');
  const script = String(table?.rows?.[row]?.scriptname ?? '');
  if(!script || script === '****') return;
  GameState.NWScript.Load(script)?.run(creature);
}

/**
 * The timed heartbeat: the creature's own script, then the script of the state
 * it is in (fear, confusion). While in such a state only the state's script
 * can give it orders.
 */
export function runTimedHeartbeat(creature: Creature): void {
  // TSL holds a confused creature before its own heartbeat, so that script's
  // orders don't take.
  if(GameState.GameKey === GameEngineType.TSL && isConfusedState(getActiveSetStateType(creature))){
    creature.setCommadable(0);
  }
  creature.triggerHeartbeat();

  const row = stateScriptRow(getActiveSetStateType(creature));
  if(row < 0) return;
  runStateScript(creature, row);
  creature.setCommadable(0);
}

/** @param ready whether the creature has spawned and the module runs its events */
export function updateCreatureHeartbeat(creature: Creature, delta: number, ready: boolean): void {
  creature._aiHeartbeatElapsedMs += 1000 * delta;
  if(!creature.heartbeatDue && creature._aiHeartbeatElapsedMs < creature.heartbeatIntervalMs) return;
  if(!ready) return;
  // Restart the wait first: the scripts may make the next heartbeat due at once.
  resetHeartbeatTimer(creature);
  if(!creature.isDead()) runTimedHeartbeat(creature);
}
