import { EngineMode } from '@engine/enums/engine/EngineMode';
import { MiniGameType } from '@engine/enums/engine/MiniGameType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';

/**
 * When the 4:3 minigame aspect mask should run.
 * Enabled for swoop / turret area minigames in EngineMode.MINIGAME; TSL's
 * swoop races fill the screen.
 *
 * @file MiniGameAspectMaskGates.ts
 */
/** Design aspect matching GUI / MG HUD framing. */
export const MINIGAME_SAFE_ASPECT = 4 / 3;

export interface MiniGameAspectMaskEnableInput {
  engineMode: EngineMode;
  /** Area has a loaded MiniGame. */
  hasMiniGame: boolean;
  /** Optional type gate — undefined means any MG type. */
  miniGameType?: MiniGameType;
  game?: GameEngineType;
}

export function resolveMiniGameAspectMaskPass(
  input: MiniGameAspectMaskEnableInput
): boolean {
  if(input.engineMode !== EngineMode.MINIGAME) return false;
  if(!input.hasMiniGame) return false;
  if(input.miniGameType === undefined) return true;
  return (
    (input.miniGameType === MiniGameType.SWOOPRACE && input.game !== GameEngineType.TSL) ||
    input.miniGameType === MiniGameType.TURRET
  );
}
