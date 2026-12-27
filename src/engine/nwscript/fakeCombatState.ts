import { StandardFaction } from "@core/enums/nwscript/StandardFaction";
import { ExcitedDurationRow } from "@engine/combat/combatEngagement";
import type { Creature } from "@engine/module/creature/Creature";

/** The creature is in a fight of its own, not only alerted or posing. */
export function isInRealCombat(creature: Creature): boolean {
  return !!creature.combatData?.combatState && creature.combatStateReason === ExcitedDurationRow.Damage;
}

/**
 * TSL SetFakeCombatState. The stance holds until it is turned off or a real
 * fight begins, and turning it off leaves a real fight alone. Neutral creatures
 * can't be put in combat.
 */
export function setFakeCombatState(creature: Creature, enable: boolean): void {
  if(enable){
    if(isInRealCombat(creature)) return;
    const allowed = creature.faction?.id !== StandardFaction.NEUTRAL;
    creature.setCombatState(allowed, ExcitedDurationRow.SpellCast, allowed);
    return;
  }
  if(creature.combatData?.combatState && creature.combatStateReason === ExcitedDurationRow.SpellCast){
    creature.setCombatState(false, ExcitedDurationRow.SpellCast);
  }
}
