import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Creature } from "@engine/module/creature/Creature";
import { isCreature } from "@engine/module/guards/isCreature";

/**
 * CancelCombat(oCreature): cancels combat for that creature only.
 *
 * Party members are not cancelled together. The AI calls CancelCombat on a
 * companion that has no visible target before it follows the leader; that
 * must not wipe the leader's attack.
 */
export function cancelCombatForScript(object: GameObject | undefined): void {
  if(!isCreature(object)) return;
  (object as Creature).cancelCombat();
}
