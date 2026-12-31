import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const roles: string[] = [];
jest.mock('@engine/multiplayer/hero/guestHeroes', () => ({ forgetGuestHeroes: jest.fn(), addHero: jest.fn(), enterHero: jest.fn(), enterSavedHeroes: jest.fn(), heroBehind: jest.fn() }));
jest.mock('@engine/multiplayer/hero/storyParty', () => ({ isGuestHero: () => false }));
jest.mock('@engine/multiplayer/mods/heroScripts', () => ({ heroEntered: jest.fn() }));
jest.mock('@engine/multiplayer/bags/guestBags', () => ({ setBagOwners: jest.fn(), withBag: jest.fn() }));
jest.mock('@engine/multiplayer/private-talks/privateTalk', () => ({ setGlobalOwners: jest.fn() }));
jest.mock('@engine/multiplayer/multiplayerRole', () => ({ setMultiplayerRole: (role: string) => { roles.push(role); }, setRemoteCreatures: jest.fn() }));
jest.mock('@engine/pathfinding/openWalkLocation', () => ({ findOpenWalkLocation: jest.fn() }));
jest.mock('@engine/runtime/EngineLocation', () => ({ __esModule: true, default: class {} }));
jest.mock('@engine/runtime/GameState', () => ({ GameState: { PartyManager: { party: [] as unknown[] } } }));

import { hasSecondHeroSeat, provideSecondHero, secondHeroSeat } from '@engine/combat-sim/SecondHeroSeat';
import { SecondHero } from '@engine/multiplayer/hero/SecondHero';

describe('the second hero', () => {
  beforeEach(() => { roles.length = 0; });

  it('takes the seat that the combat simulator keeps for them', () => {
    provideSecondHero(() => new SecondHero());
    expect(hasSecondHeroSeat()).toBe(true);
    expect(secondHeroSeat()).toBeInstanceOf(SecondHero);
    expect(secondHeroSeat()).not.toBe(secondHeroSeat());
  });

  it('leaves a fight for one a game for one', () => {
    new SecondHero().expect(false);
    expect(roles).toEqual(['single']);
  });

  it('makes the game a host\'s for two, and gives that up when the fight stops', () => {
    const second = new SecondHero();
    second.expect(true);
    expect(roles.at(-1)).toBe('host');
    second.leave();
    expect(roles.at(-1)).toBe('single');
  });

  it('says so when there is nobody to order, or to bring back from a save', async () => {
    const second = new SecondHero();
    expect(second.order('attack', undefined)).toBe('The second hero is down.');
    await expect(second.comeBack()).rejects.toThrow('could not be brought back');
  });
});
