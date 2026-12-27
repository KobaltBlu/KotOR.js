import { ActionType } from '@core/enums/actions/ActionType';
import type { Creature } from '@engine/module/creature/Creature';
import type { GameObject } from '@engine/module/game-object/GameObject';
import { isCreature } from '@engine/module/guards/isCreature';
import { isTrigger } from '@engine/module/guards/isTrigger';

/**
 * On the way to talk to someone, the character takes no clicks in the world,
 * until the conversation starts or the walk is called off.
 */
export function isWalkingToTalk(pc: Creature | undefined): boolean {
  return !!pc?.actionQueue?.some((action) => action.type === ActionType.ActionDialogObject);
}

/**
 * Clicking the selected object drops the character's current orders first, so
 * they break off a fight to open a door, search a container or talk. Only an
 * attack ordered during combat joins the round that is already running.
 */
export function clearOrdersForClick(pc: Creature, object: GameObject): void {
  // A mine the character has no skill for is left alone.
  if(isTrigger(object) && !object.canBeWorkedOnBy(pc)) return;
  const attacking = isCreature(object) && !object.isDead() && object.isHostile(pc);
  if(attacking && pc.combatData?.combatState) return;
  pc.clearAllActions(true);
}
