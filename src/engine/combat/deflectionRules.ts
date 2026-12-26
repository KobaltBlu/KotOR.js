import { GameEffectSetStateType } from "@core/enums/effects/GameEffectSetStateType";
import { CreatureStance } from "@engine/enums/engine/CreatureStance";
import type { Creature } from "@engine/module/creature/Creature";

/** Damage flag of blaster fire, the only kind TSL's Jedi Defense feats stop. */
export const BLASTER_DAMAGE_FLAG = 0x1000;

/**
 * TSL: whether a creature is too helpless, or too deep in meditation, to turn
 * a bolt. Confusion alone doesn't stop it.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file deflectionRules.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export function isUnableToDeflect(creature: Creature): boolean {
  if(creature.getDeadTemp?.()) return true;
  if(creature.stance === CreatureStance.MEDITATIVE) return true;
  if(!creature.isDebilitated?.()) return false;
  const state = creature.getDebilitatedState?.() ?? 0;
  return state !== GameEffectSetStateType.CONFUSED && state !== GameEffectSetStateType.DROID_CONFUSED;
}
