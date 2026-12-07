import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine";

/**
 * Fill texture for a party portrait's health bar.
 *
 * KotOR on PC turns the bar green while the member is poisoned and red
 * otherwise. TSL and the Xbox games keep the bar from the GUI file, so they
 * get no override.
 *
 * @file partyVitalityFill.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export function partyVitalityFill(poisoned: boolean): string | undefined {
  if(GameState.GameKey != GameEngineType.KOTOR) return undefined;
  return poisoned ? 'greenfill' : 'redfill';
}
