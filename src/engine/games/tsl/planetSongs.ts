import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";

const OPTION = 'Game Options.UnlockedPlanetSongs';

/** Entering a planet's area adds its songs to the title screen's music list. The area name starts with the planet's number. */
export function unlockPlanetSongs(moduleName: string): void {
  if(GameState.GameKey !== GameEngineType.TSL || !GameState.iniConfig) return;
  if(!/^\d/.test(moduleName ?? '')) return;
  const unlocked = parseInt(String(GameState.iniConfig.getProperty(OPTION) ?? '0'), 10) || 0;
  const next = unlocked | (1 << Number(moduleName[0]));
  if(next === unlocked) return;
  GameState.iniConfig.setProperty(OPTION, next);
  void GameState.iniConfig.save();
}
