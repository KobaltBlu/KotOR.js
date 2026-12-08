import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { MiniGameType } from "@engine/enums/engine/MiniGameType";

/**
 * What a left-button press on the game canvas does in a minigame.
 *
 * KotOR: the press fires, whatever the minigame. In a swoop race the player's
 * fire script is the gear shift, so this is how the bike gets out of neutral
 * and moves up through the gears (the race tutorial says to left-click).
 * TSL: a turret fires; a swoop runs the player's accelerate script.
 *
 * Nothing happens while the game is paused or the minigame has no player.
 *
 * @file minigamePrimaryPress.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export interface MinigamePressPlayer {
  fire(): void;
  onAccelerate(): void;
}

export interface MinigamePressTarget {
  type: MiniGameType;
  player?: MinigamePressPlayer | null;
}

export function minigamePrimaryPress(
  miniGame: MinigamePressTarget | null | undefined,
  gameKey: GameEngineType,
  paused: boolean,
): void {
  if(paused) return;
  const player = miniGame?.player;
  if(!player) return;
  if(gameKey === GameEngineType.TSL && miniGame.type === MiniGameType.SWOOPRACE){
    player.onAccelerate();
    return;
  }
  player.fire();
}
