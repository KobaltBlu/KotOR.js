/**
 * Runtime context for creature ServerToClientAnimation row resolution.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file CreatureAnimationContext.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
import type { GameEngineType } from '@core/enums/engine/GameEngineType';

export interface CreatureAnimationContext {
  simple: boolean;
  injured: boolean;
  poisoned: boolean;
  diseased: boolean;
  weaponType: number;
  /** False while a lightsaber in hand is switched off: walking and running are then unarmed. */
  weaponLit?: boolean;
  /** TSL: empty-handed with the unarmed training feat. */
  trainedUnarmed?: boolean;
  /** Every weapon in hand is a lightsaber. */
  onlyLightsabers?: boolean;
  /** In stealth mode: walking and running use the stealth walk. */
  stealth?: boolean;
  /** So slow for its stride that a run would look wrong: running uses the walk. */
  slowRunner?: boolean;
  /** K1 vs TSL row selection (e.g. droid utility). */
  gameKey: GameEngineType;
}
