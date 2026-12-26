import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { isTooFarToHelp } from '@engine/multiplayer/hero/callsForHelp';
import { setFollowers } from '@engine/multiplayer/hero/followers';
import { setMultiplayerRole, setRemoteCreatures } from '@engine/multiplayer/multiplayerRole';
import { GameState } from '@engine/runtime/GameState';
import { Vector3 } from '@math';

const at = (id: number, x: number): any => ({ id, position: new Vector3(x, 0, 0) });
let host: any, carth: any, juhani: any, hero: any;

beforeEach(() => {
  [host, carth, juhani, hero] = [at(1, 0), at(2, 2), at(3, 60), at(4, 62)];
  (GameState as any).PartyManager = { party: [host, carth, juhani, hero] };
  setMultiplayerRole('host');
  setRemoteCreatures([juhani.id]);
  setFollowers(new Map([[hero.id, juhani]]));
});
afterEach(() => {
  setMultiplayerRole('single');
  setFollowers(new Map());
});

describe('isTooFarToHelp', () => {
  it('keeps everyone with their own player when the players are apart', () => {
    expect(isTooFarToHelp(hero, host)).toBe(true);
    expect(isTooFarToHelp(carth, juhani)).toBe(true);
    expect(isTooFarToHelp(hero, juhani)).toBe(false);
    expect(isTooFarToHelp(carth, host)).toBe(false);
  });

  it('lets everyone help when the players are together', () => {
    juhani.position.x = hero.position.x = 10;
    expect(isTooFarToHelp(hero, host)).toBe(false);
    expect(isTooFarToHelp(carth, juhani)).toBe(false);
  });

  it('goes by where the player is, so that someone who strayed comes back to the fight', () => {
    hero.position.x = 0;
    juhani.position.x = 60;
    expect(isTooFarToHelp(hero, juhani)).toBe(false);
  });

  it('leaves the host\'s own companions, strangers and single player alone', () => {
    carth.position.x = 100;
    expect(isTooFarToHelp(host, carth)).toBe(false);
    expect(isTooFarToHelp(hero, at(9, 500))).toBe(false);
    setMultiplayerRole('single');
    expect(isTooFarToHelp(hero, host)).toBe(false);
  });
});
