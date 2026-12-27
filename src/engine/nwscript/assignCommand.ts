import { queueEvent } from "@engine/events/queueEvent";
import { GameState } from "@engine/runtime/GameState";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { NWScriptInstance } from "@engine/nwscript/NWScriptInstance";

export interface StoredAction {
  script: NWScriptInstance;
  offset: number;
}

/**
 * AssignCommand does not run the action straight away. It is posted to the
 * module event queue with no delay and runs, with the subject as its caller,
 * once the current script and anything that script is part of (a dialog
 * reply, for one) has finished.
 */
export function queueAssignCommand(subject: GameObject, action: StoredAction): boolean {
  if(!action?.script){
    return false;
  }
  const module = GameState.module;
  if(!module?.timeManager){
    // No module to queue on (a script run outside the game world).
    action.script.setCaller(subject);
    action.script.seekTo(action.offset);
    action.script.runScript();
    return true;
  }
  const now = module.timeManager.getFutureTimeFromSeconds(0);
  const event = new GameState.GameEventFactory.EventTimedEvent();
  event.setCaller(subject);
  event.setObject(subject);
  event.setDay(now.pauseDay);
  event.setTime(now.pauseTime);
  event.setNWScript(action.script);
  event.setInstructionPtr(action.offset);
  queueEvent(module.eventQueue, event);
  return true;
}
