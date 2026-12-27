import { SignalEventType } from "@core/enums";
import { ModuleTriggerType } from "@core/enums/module/ModuleTriggerType";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { isDoor } from "@engine/module/guards/isDoor";
import { isTrigger } from "@engine/module/guards/isTrigger";
import { ensureMovementState } from "@engine/movement/creatureMovementState";
import { GameState } from "@engine/runtime/GameState";

/**
 * Someone outside the party has walked up to a door or trigger that leads
 * elsewhere. An open door, or the trigger, is clicked by them; a closed door
 * is in their way, and their OnBlocked script decides what to do about it.
 */
export function reachTransition(walker: Creature, target: GameObject | undefined): void {
  if(!target || walker.isPartyMember()) return;
  if(isDoor(target)){
    if(!target.isLinked()) return;
    if(!target.isOpen()){
      ensureMovementState(walker).blockingObject = target;
      walker.onBlocked();
      return;
    }
  }else if(!isTrigger(target) || target.type === ModuleTriggerType.TRAP){
    return;
  }

  const event = new GameState.GameEventFactory.EventSignalEvent();
  event.setCaller(walker);
  event.setObject(target);
  event.setDay(GameState.module.timeManager.pauseDay);
  event.setTime(GameState.module.timeManager.pauseTime);
  event.eventType = SignalEventType.OnClicked;
  GameState.module.addEvent(event);
}
