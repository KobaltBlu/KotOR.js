import { GameEngineType } from "@core/enums/engine/GameEngineType";
import type { Creature } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";
import {
  APPEARANCE_EVIL_BODY_ALIGN_MAX,
  SWCreatureAppearance,
} from "@engine/rules/SWCreatureAppearance";
import { GameState } from "@engine/runtime/GameState";

/**
 * TSL clothing that changes who the wearer looks like. A body model column of
 * appearance.2da can hold `&N` in place of a model: wearing that kind of
 * clothing (or, for column A, none) switches the wearer to row N.
 *
 * @file clothedAppearance.ts
 */

/** Body letters past L read column L. */
const MAX_ROW_SWITCH_BODY = 12;
/** The body letter of plain clothes. */
const CLOTHES_BODY = 2;

/** The Handmaiden's rows go by her clothes and alignment. */
const HANDMAIDEN_TAG = "handmaiden";
const HANDMAIDEN_CLOTHES = 454;
const HANDMAIDEN_CLOTHES_EVIL = 669;
const HANDMAIDEN_OTHER = 638;

/** The row `creature` switches to in `armor` (nothing worn when undefined); its own row when it stays. */
export function getClothedAppearance(creature: Creature, armor: Item | undefined): number {
  const row = creature.appearance;
  // A disguise wins over clothes.
  if(GameState.GameKey !== GameEngineType.TSL || creature.pm_IsDisguised) return row;

  const body = armor?.getBodyVariation();
  const handmaiden = !!armor && creature.getTag()?.toLowerCase() === HANDMAIDEN_TAG;
  if(handmaiden){
    if(!body || SWCreatureAppearance.clampBodyVariationIndex(body, MAX_ROW_SWITCH_BODY) !== CLOTHES_BODY){
      return HANDMAIDEN_OTHER;
    }
    return creature.getGoodEvil() < APPEARANCE_EVIL_BODY_ALIGN_MAX ? HANDMAIDEN_CLOTHES_EVIL : HANDMAIDEN_CLOTHES;
  }

  const index = SWCreatureAppearance.clampBodyVariationIndex(body || 1, MAX_ROW_SWITCH_BODY);
  return creature.creatureAppearance?.getRowSwitch(index) || row;
}

/** Switch `creature` to the row its clothes call for. True when it changed; its model must be loaded again. */
export function applyClothedAppearance(creature: Creature, armor: Item | undefined): boolean {
  const row = getClothedAppearance(creature, armor);
  if(row === creature.appearance) return false;
  creature.setAppearance(row);
  return true;
}
