import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { GameState } from "@engine/runtime/GameState";
import type { GameObject } from "@engine/module/game-object/GameObject";

/** Seconds someone stands still after opening or closing a door. */
const DOOR_PAUSE_SECONDS = 0.5;

/**
 * Whoever opens or closes a door gives it a moment before the next order.
 *
 * @file doorPause.ts
 */
export function queueDoorPause(owner: GameObject, groupId: number): void {
  const wait = new GameState.ActionFactory.ActionWait(undefined, groupId);
  wait.setParameter(0, ActionParameterType.FLOAT, DOOR_PAUSE_SECONDS);
  owner.actionQueue.addFront(wait);
}
