import { describe, expect, it } from "@jest/globals";
import { readServiceAddress } from "@engine/multiplayer/lobby/lobbySettings";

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
