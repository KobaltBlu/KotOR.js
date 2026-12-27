import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";

/** Title scene per main villain, as GBL_MAIN_SITH_LORD counts them. */
const TITLE_SCENES = ['mainmenu01', 'mainmenu02', 'mainmenu03', 'mainmenu04', 'mainmenu05'];

/** The scene that has the player's character standing in it. */
export const PLAYER_TITLE_SCENE = 4;

/** The movies that close the game. */
const ENDING_MOVIES = ['malmov12', 'malmov14'];

const isTSL = () => GameState.GameKey === GameEngineType.TSL;

const readOption = (name: string): number =>
  parseInt(String(GameState.iniConfig?.getProperty(`Game Options.${name}`) ?? '0'), 10) || 0;

const writeOption = (name: string, value: number): void =>
  GameState.iniConfig?.setProperty(`Game Options.${name}`, value);

export interface TitlePlayer {
  gender: number;
  appearance: number;
  bodyVariation: number;
  textureVariation: number;
}

export function titleScene(): number {
  return readOption('CurSithLord');
}

export function titleSceneModel(scene: number): string {
  return TITLE_SCENES[scene] ?? TITLE_SCENES[0];
}

export function titlePlayer(): TitlePlayer {
  return {
    gender: readOption('PCGender'),
    appearance: readOption('AppearanceType'),
    bodyVariation: readOption('BodyVariation'),
    textureVariation: readOption('TextureVariation'),
  };
}

/** The second game's title screen follows the story: keep what it shows with the options. */
export function rememberTitleScreen(): void {
  if(!isTSL() || !GameState.iniConfig || !GameState.module) return;
  writeOption('CurSithLord', GameState.GlobalVariableManager.GetGlobalNumber('GBL_MAIN_SITH_LORD') & 0xFF);
  const player = GameState.PartyManager.Player;
  if(player){
    const armor = player.equipment?.ARMOR;
    writeOption('PCGender', player.gender);
    writeOption('AppearanceType', player.appearance);
    writeOption('BodyVariation', armor?.getBodyVariationByte() ?? 0);
    writeOption('TextureVariation', armor?.getTextureVariation() ?? 1);
  }
  void GameState.iniConfig.save();
}

/** Queueing an ending counts one more finished game, for the options and the scripts. */
export function noteQueuedMovie(name: string): void {
  if(!isTSL() || !ENDING_MOVIES.includes(name.toLowerCase())) return;
  const completed = (readOption('GameCompleted') + 1) & 0xFF;
  writeOption('GameCompleted', completed);
  GameState.GlobalVariableManager.SetGlobalNumber('GBL_GAME_COMPLETE', completed);
  rememberTitleScreen();
}
