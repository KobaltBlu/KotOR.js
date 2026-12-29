import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { PartyManager } from '@engine/managers/PartyManager';
import { setFollowers } from '@engine/multiplayer/hero/followers';
import { FIRST_HERO_NUMBER } from '@engine/multiplayer/hero/storyParty';
import { setMultiplayerRole, setRemoteCreatures } from '@engine/multiplayer/multiplayerRole';
import { GameState } from '@engine/runtime/GameState';

const member = (id: number, npcId: number): any => ({ id, npcId, getPortraitResRef: () => `po_${id}`, perceptionList: [], clearVisibleList: () => {} });
const player = member(1, -1);
const carth = member(2, 1);
const mission = member(3, 2);
const hero = member(4, FIRST_HERO_NUMBER);
const order = () => PartyManager.party.map((m) => m.id);

beforeEach(() => {
  (GameState as any).PartyManager = PartyManager;
  PartyManager.party = [player, carth, mission, hero];
  jest.spyOn(PartyManager, 'resetFollowPath').mockImplementation(() => {});
});
afterEach(() => {
  setMultiplayerRole('single');
  setFollowers(new Map());
  PartyManager.party = [];
  jest.restoreAllMocks();
});

describe('the party\'s order with a guest\'s hero in it', () => {
  it('counts places without the hero', () => {
    PartyManager.PortraitOrder = [];
    expect(PartyManager.GetCreatureStartingPartyIndex(member(9, 3))).toBe(3);
    PartyManager.RebuildPortraitOrder();
    expect(PartyManager.PortraitOrder).toEqual(['po_1', 'po_2', 'po_3']);
  });

  it('never makes the hero the host\'s leader', () => {
    setMultiplayerRole('host');
    PartyManager.SwitchLeaderAtIndex(3);
    expect(order()).toEqual([1, 2, 3, 4]);
    PartyManager.ShiftLeader();
    expect(order()).toEqual([2, 3, 1, 4]);
  });

  it('passes over companions someone else plays', () => {
    setMultiplayerRole('host');
    setRemoteCreatures([carth.id]);
    PartyManager.ShiftLeader();
    expect(order()).toEqual([3, 1, 2, 4]);
  });

  it('passes over a guest\'s companion while the guest plays their hero', () => {
    setMultiplayerRole('host');
    setRemoteCreatures([hero.id]);
    setFollowers(new Map([[carth.id, hero]]));
    PartyManager.SwitchLeaderAtIndex(1);
    expect(order()).toEqual([1, 2, 3, 4]);
    PartyManager.ShiftLeader();
    expect(order()).toEqual([3, 1, 2, 4]);
  });

  it('stays as it is on a guest', () => {
    setMultiplayerRole('guest');
    PartyManager.party = [hero, player, carth];
    PartyManager.ShiftLeader();
    expect(order()).toEqual([4, 1, 2]);
  });

  it('goes round in single player as before', () => {
    PartyManager.party = [player, carth, mission];
    PartyManager.ShiftLeader();
    expect(order()).toEqual([2, 3, 1]);
  });
});
