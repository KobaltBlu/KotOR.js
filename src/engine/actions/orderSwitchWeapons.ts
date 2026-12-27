import { GameState } from "@engine/runtime/GameState";
import { ensureCombatDispatcher } from "@engine/combat/combatDispatcher";
import type { Creature } from "@engine/module/creature/Creature";

/**
 * The player tells a character to change over to the other weapon set (TSL).
 * In a fight it lines up with the other combat orders; otherwise it replaces
 * whatever the character was doing. Presses within a second of the last are
 * ignored.
 *
 * @file orderSwitchWeapons.ts
 */
export function orderSwitchWeapons(creature: Creature): void {
  if(!creature.getCommadable() || !creature.startSwapDelay()) return;
  if(creature.combatData?.combatState && creature.combatRound){
    creature.combatRound.addSwitchWeaponsAction();
    ensureCombatDispatcher(creature);
    return;
  }
  GameState.ActionFactory.AddSwitchWeaponsAction(creature, { clear: true });
}
