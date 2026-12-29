import { randomToken } from "@engine/multiplayer/session/randomToken";
import { GameState } from "@engine/runtime/GameState";

const NAME_KEY = 'Multiplayer.PlayerName';
const KEY_KEY = 'Multiplayer.PlayerKey';
const SERVICE_KEY = 'Multiplayer.LobbyService';
/** Builds already out there use this address: the service behind it may move, the name may not. */
export const DEFAULT_SERVICE = 'wss://lobby.swkotor.net';

function read(key: string): string {
  return String(GameState.iniConfig?.getProperty(key) ?? '').trim();
}

function write(key: string, value: string): void {
  GameState.iniConfig?.setProperty(key, value);
  void GameState.iniConfig?.save();
}

export const MAX_NAME = 24;
/** Players have to give one before they can host or join. */
export const hasPlayerName = (): boolean => !!read(NAME_KEY);
export const playerName = (): string => read(NAME_KEY) || 'Player';
/** A blank one leaves the name as it was. */
export function setPlayerName(name: string): void {
  if(name.trim()) write(NAME_KEY, name.trim());
}

/** Made up once for this copy of the game. Hosts tell players apart by it; nobody gets to see it. */
export function playerKey(): string {
  if(!read(KEY_KEY)) write(KEY_KEY, randomToken());
  return read(KEY_KEY);
}

/** Where invite codes come from. */
export const lobbyService = (): string => read(SERVICE_KEY) || DEFAULT_SERVICE;

/** Full address of a lobby service as typed; undefined when it is not one. Only this computer may go without encryption. */
export function readServiceAddress(text: string): string | undefined {
  const typed = text.trim();
  try{
    const url = new URL(/^wss?:\/\//i.test(typed) ? typed : `wss://${typed}`);
    if(!/^wss?:$/.test(url.protocol) || (typed.includes('://') && !/^wss?:/i.test(typed))) return undefined;
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if(!url.hostname || url.username || (url.protocol === 'ws:' && !local)) return undefined;
    return url.href.replace(/\/+$/, '');
  }catch{
    return undefined;
  }
}

/** Blank goes back to the usual one. */
export const setLobbyService = (address: string): void => write(SERVICE_KEY, address === DEFAULT_SERVICE ? '' : address);
