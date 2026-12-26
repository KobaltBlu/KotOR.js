import { CExoLocString } from "@core/resource/CExoLocString";
import { isMultiplayerHost } from "@engine/multiplayer/multiplayerRole";
import { GameState } from "@engine/runtime/GameState";

const hostName = (): string | undefined =>
  GameState.PartyManager.ActualPlayerTemplate?.getFieldByLabel('FirstName')?.getCExoLocString()?.getValue();

/**
 * In a multiplayer game an object's template can name whoever it is for:
 * <FullName> is the host's character, and <CUSTOM5> what a script set as token 5.
 * The name becomes plain text as the object enters the game, so it reads the
 * same for every player and in a saved game.
 */
export function writeOutName(object: { name: string; locName?: CExoLocString }): void {
  if(!isMultiplayerHost() || !object.name?.includes('<')) return;
  const name = object.name
    .replace(/<FullName>/g, (token) => hostName() ?? token)
    .replace(/<CUSTOM(\d+)>/g, (token, number) => GameState.module?.customTokens.get(Number(number)) ?? token);
  if(name === object.name) return;
  object.name = name;
  object.locName = new CExoLocString().addSubString(name);
}
