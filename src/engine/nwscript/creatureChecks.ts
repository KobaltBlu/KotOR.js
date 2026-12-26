import type { Creature } from "@engine/module/creature/Creature";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameEffectSetStateType } from "@core/enums/effects/GameEffectSetStateType";
import { GameState } from "@engine/runtime/GameState";

/**
 * GetIsDebilitated: a party member who is down, or a creature held by a state
 * effect. In TSL confused creatures and droids can still act, so they are not
 * reported.
 */
export function isDebilitatedForScript(creature: Creature): boolean {
  if(creature.isPartyMember() && creature.getHP() < 1) return true;
  const state = creature.getDebilitatedState();
  if(GameState.GameKey === GameEngineType.TSL && (
    state === GameEffectSetStateType.CONFUSED || state === GameEffectSetStateType.DROID_CONFUSED
  )){
    return false;
  }
  return state !== 0;
}

/**
 * Whether a script that doesn't cheat can have the creature cast the power:
 * one of its classes has to know it, and it has to be able to pay.
 */
export function canCastForScript(creature: Creature, spellId: number): boolean {
  return creature.classes.some((c) => c.getSpells().some((spell) => spell.id === spellId))
    && creature.hasForcePointsFor(new GameState.TalentSpell(spellId));
}
