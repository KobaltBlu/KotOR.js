import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine";
import type { GUIRGB } from "@engine/gui/guiTextPalette";

/**
 * Fill texture for a party portrait's health bar.
 *
 * KotOR on PC turns the bar green while the member is poisoned and red
 * otherwise. TSL keeps the texture from the GUI file and colours it instead.
 *
 * @file partyVitalityFill.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export function partyVitalityFill(poisoned: boolean): string | undefined {
  if(GameState.GameKey != GameEngineType.KOTOR) return undefined;
  return poisoned ? 'greenfill' : 'redfill';
}

const TSL_POISONED: GUIRGB = Object.freeze({ r: 0.28, g: 0.92, b: 0.11 });
const TSL_HEALTHY: GUIRGB = Object.freeze({ r: 0.74, g: 0.11, b: 0 });

/** Colour of a party portrait's health bar in TSL. */
export function partyVitalityColour(poisoned: boolean): GUIRGB | undefined {
  if(GameState.GameKey != GameEngineType.TSL) return undefined;
  return poisoned ? TSL_POISONED : TSL_HEALTHY;
}
