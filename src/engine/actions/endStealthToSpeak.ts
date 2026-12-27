import type { GameObject } from "@engine/module/game-object/GameObject";
import { isCreature } from "@engine/module/guards/isCreature";

const ACTIVITY_STEALTH = 1;

/** A creature that carries out an order to speak stops hiding. */
export function endStealthToSpeak(speaker: GameObject): void {
  if(!isCreature(speaker)) return;
  speaker.activityManager(2);
  speaker.setActivity(ACTIVITY_STEALTH, false, 0);
}
