import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";
import type { Creature } from "@engine/module/creature/Creature";

/**
 * TSL Confusion powers: who they can be aimed at, and the globals that allow
 * only one confused human, beast and droid at a time.
 *
 * @file confusionPowers.ts
 */

const RACE_HUMAN = 6;
const SUBRACE_BEAST = 2;

const FORCE_CONFUSION_WEAK = 181;
const BEAST_TRICK = 182;
const BEAST_CONFUSION = 184;
const FORCE_CONFUSION = 200;
const DROID_TRICK = 201;
const DROID_CONFUSION = 269;

const FEAT_DROID_TRICK = 234;
const FEAT_DROID_CONFUSION = 235;

const DROID_CONFUSION_ACTIVE = '000_Droid_Conf_Active';

/** Confusion power → the global that is 1 while its victim is still confused. */
const ACTIVE_GLOBALS: Readonly<Record<number, string>> = {
  [BEAST_CONFUSION]: '000_Beast_Conf_Active',
  [FORCE_CONFUSION]: '000_Human_Conf_Active',
  [DROID_CONFUSION]: DROID_CONFUSION_ACTIVE,
};

function isActive(global: string): boolean {
  return (GameState.GlobalVariableManager.GetGlobalNumber(global) | 0) > 0;
}

/** Whether a known power belongs in the menu for this target. */
export function confusionFitsTarget(spellId: number, target: Creature | undefined): boolean {
  if(GameState.GameKey !== GameEngineType.TSL) return true;
  const beast = target?.getRace?.() === RACE_HUMAN && target.getSubRace() === SUBRACE_BEAST;
  if(beast && (spellId === FORCE_CONFUSION_WEAK || spellId === FORCE_CONFUSION)) return false;
  if(!beast && (spellId === BEAST_TRICK || spellId === BEAST_CONFUSION)) return false;
  const global = ACTIVE_GLOBALS[spellId];
  return !global || !isActive(global);
}

/** The feat a droid can be confused with right now and the power it casts. */
export function droidConfusionFor(caster: Creature): { feat: number; spell: number } | undefined {
  if(GameState.GameKey !== GameEngineType.TSL) return undefined;
  if(caster.getHasFeat(FEAT_DROID_CONFUSION) && !isActive(DROID_CONFUSION_ACTIVE)){
    return { feat: FEAT_DROID_CONFUSION, spell: DROID_CONFUSION };
  }
  if(caster.getHasFeat(FEAT_DROID_TRICK)){
    return { feat: FEAT_DROID_TRICK, spell: DROID_TRICK };
  }
  return undefined;
}

/** The feat that grants a droid confusion power; undefined for every other power. */
export function droidConfusionFeat(spellId: number): number | undefined {
  if(GameState.GameKey !== GameEngineType.TSL) return undefined;
  if(spellId === DROID_CONFUSION) return FEAT_DROID_CONFUSION;
  if(spellId === DROID_TRICK) return FEAT_DROID_TRICK;
  return undefined;
}

/** The confused creature is itself again: the power can be used once more. */
export function clearConfusion(spellId: number): void {
  const global = ACTIVE_GLOBALS[spellId];
  if(global) GameState.GlobalVariableManager.SetGlobalNumber(global, 0);
}

/** Nobody stays confused from one module to the next. */
export function clearAllConfusion(): void {
  if(GameState.GameKey !== GameEngineType.TSL) return;
  for(const global of Object.values(ACTIVE_GLOBALS)){
    GameState.GlobalVariableManager.SetGlobalNumber(global, 0);
  }
}
