import { setClientCombatMode } from "@engine/combat/combatEngagement";
import type { Creature } from "@engine/module/creature/Creature";

/**
 * The player disengages: leave combat mode, clear every queued action and the
 * combat round's schedule, then drop the attack and spell targets. Unlike a
 * script clearing the actions, this also forgets who they were fighting, so nothing re-queues an attack on the old
 * target once the queue is empty.
 */
export function clearAllCombatActions(oPC: Creature | undefined): void {
  if (!oPC) return;
  setClientCombatMode(oPC, false);
  oPC.clearAllActions(true);
  const round = oPC.combatRound;
  round?.clearActions?.();
  if (round) {
    round.attackTarget = undefined;
    round.disengaged = true;
  }
  const data = oPC.combatData;
  if (data) {
    data.lastAttackTarget = undefined;
    data.lastAttemptedAttackTarget = undefined;
    data.lastSpellTarget = undefined;
    data.lastAttemptedSpellTarget = undefined;
  }
}
