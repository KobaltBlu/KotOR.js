import type { GameEvent } from "@engine/events/GameEvent";
import { ModuleCalendar } from "@engine/module/ModuleCalendar";

/**
 * Put an event in the queue at its time: before the first one that is due
 * later, and after those due at the same moment.
 */
export function queueEvent(queue: GameEvent[], event: GameEvent): void {
  let index = queue.length;
  while(index > 0 && ModuleCalendar.comparePauseDayTime(queue[index - 1].day, queue[index - 1].time, event.day, event.time) > 0){
    index--;
  }
  queue.splice(index, 0, event);
}
