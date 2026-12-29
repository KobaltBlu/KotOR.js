import { afterEach, describe, expect, it } from "@jest/globals";
import { DEFAULT_SERVICE, hasPlayerName, lobbyService, playerKey, playerName, readServiceAddress, setLobbyService, setPlayerName } from "@engine/multiplayer/lobby/lobbySettings";
import { GameState } from "@engine/runtime/GameState";

const config = GameState.iniConfig;
afterEach(() => { GameState.iniConfig = config; });

function useEmptySettings(): void {
  const settings: Record<string, string> = {};
  GameState.iniConfig = { getProperty: (key: string) => settings[key], setProperty: (key: string, value: string) => { settings[key] = value; }, save: async (): Promise<void> => undefined } as any;
}

describe('playerName', () => {
  it('is missing until the player gives one, and a blank one changes nothing', () => {
    useEmptySettings();
    expect(hasPlayerName()).toBe(false);
    setPlayerName('  ');
    expect(hasPlayerName()).toBe(false);
    setPlayerName(' Alex ');
    setPlayerName('');
    expect(playerName()).toBe('Alex');
  });
});

describe('playerKey', () => {
  it('is made up once and then stays', () => {
    useEmptySettings();
    const key = playerKey();
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    setPlayerName('Someone else');
    expect(playerKey()).toBe(key);
  });
});

describe('lobbyService', () => {
  it('is the usual one until the player sets their own, and again once they clear it', () => {
    useEmptySettings();
    expect(lobbyService()).toBe(DEFAULT_SERVICE);
    setLobbyService('wss://lobby.example.com');
    expect(lobbyService()).toBe('wss://lobby.example.com');
    setLobbyService('');
    expect(lobbyService()).toBe(DEFAULT_SERVICE);
  });
});

describe('readServiceAddress', () => {
  it('takes an address with or without its scheme', () => {
    expect(readServiceAddress('lobby.example.com')).toBe('wss://lobby.example.com');
    expect(readServiceAddress(' wss://lobby.example.com/ ')).toBe('wss://lobby.example.com');
  });

  it('goes without encryption only on this computer', () => {
    expect(readServiceAddress('ws://127.0.0.1:8787')).toBe('ws://127.0.0.1:8787');
    expect(readServiceAddress('ws://lobby.example.com')).toBeUndefined();
  });

  it('is undefined for anything else', () => {
    for(const text of ['', 'https://example.com', 'a b', 'wss://me:pw@example.com']) expect(readServiceAddress(text)).toBeUndefined();
  });
});
