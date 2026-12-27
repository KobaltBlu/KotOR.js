import type { Creature } from '@engine/module/creature/Creature';
import type { GameObject } from '@engine/module/game-object/GameObject';
import { isCreature } from '@engine/module/guards/isCreature';
import { isTrigger } from '@engine/module/guards/isTrigger';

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
