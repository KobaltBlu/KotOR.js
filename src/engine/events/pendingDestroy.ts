import type { GameEvent } from "@engine/events/GameEvent";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { isProtectedFromDestroy } from "@engine/module/creature/destroyProtection";
import { isCreature } from "@engine/module/guards/isCreature";
import { GameState } from "@engine/runtime/GameState";

/**
 * Creatures and placeables count down their own destroy order instead of
 * waiting in the event queue. A corpse is left out: it has its own schedule.
 */
function hasDestroyOrder(object: GameObject): boolean {
  if(!object?.willDestroy || object.destroyed) return false;
  return !(isCreature(object) && (object.corpseDestroyScheduled || object.isDead()));
}

/** Destroyed as far as the game goes, and only still fading from view. */
export function isOnlyFadingOut(object: GameObject): boolean {
  if(!hasDestroyOrder(object) || object.timeSinceDestroyStarted < object.delayUntilDestroy) return false;
  return !(isCreature(object) && isProtectedFromDestroy(object));
}

/** The destroy event to save for an object whose destroy delay is still running. */
export function createPendingDestroyEvent(object: GameObject): GameEvent | undefined {
  if(!hasDestroyOrder(object)) return undefined;
  const left = object.delayUntilDestroy - object.timeSinceDestroyStarted;
  const timeManager = GameState.module?.timeManager;
  if(!(left > 0) || !timeManager) return undefined;
  const when = timeManager.getFutureTimeFromSeconds(left);
  const event = new GameState.GameEventFactory.EventDestroyObject();
  event.setObject(object);
  event.setDay(when.pauseDay);
  event.setTime(when.pauseTime);
  return event;
}
