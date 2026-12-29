/**
 * What companions are told as they fall behind and catch up, and how far each
 * member of the party sees, both games.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/module/PlayerCharacter', () => ({ PlayerCharacter: class {} }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: () => true }));
jest.mock('@engine/loaders', () => ({ ResourceLoader: {} }));
jest.mock('@core/filesystem/GameFileSystem', () => ({ GameFileSystem: {} }));
jest.mock('@engine/save/CurrentGame', () => ({ CurrentGame: {} }));
jest.mock('@engine/pathfinding/PartyFollowPath', () => ({ partyFollowPath: { reset: jest.fn(), leaderChanged: jest.fn() } }));
jest.mock('@engine/module/creature/Creature', () => ({
  Creature: class {},
  createDefaultPartyFollowInfo: (jest.requireActual('@engine/module/creature/partyFollowInfo') as any).createDefaultPartyFollowInfo,
}));

import { GameState } from '@engine/runtime/GameState';
import { PartyManager } from '@engine/managers/PartyManager';
import { Vector3 } from '@math';

const ranges = { 11: { primaryRange: 20, secondaryRange: 20 }, 12: { primaryRange: 250, secondaryRange: 20 }, 16: { primaryRange: 25, secondaryRange: 1 } };
const ran: string[] = [];

function member(name: string, x = 0): any {
  const creature: any = { name, npcId: name === 'player' ? -1 : 0, position: new Vector3(x, 0, 0), perceptionTimer: 0, getPortraitResRef: () => name };
  creature.perceptionList = [{ object: creature, data: 3 }];
  creature.clearVisibleList = jest.fn(() => { creature.perceptionList = []; });
  return creature;
}

beforeEach(() => {
  ran.length = 0;
  Object.assign(GameState as any, {
    PartyManager, SWRuleSet: { ranges },
    NWScript: { Run: (script: string, caller: any) => { ran.push(`${script} ${caller.name}`); } },
  });
  PartyManager.CurrentMembers = [];
});

describe('the distance to the leader', () => {
  const step = (seconds = 0) => { ran.length = 0; PartyManager.UpdateCompanionDistances(seconds); return ran.slice(); };

  it('runs a script on crossing 5m, once each way', () => {
    const friend = member('friend', 5);
    PartyManager.party = [member('player'), friend];
    expect(step()).toEqual([]);
    friend.position.x = 5.1;
    expect([step(), step()]).toEqual([['k_hen_exit5m friend'], []]);
    friend.position.x = 5;
    expect([step(), step()]).toEqual([['k_hen_enter5m friend'], []]);
    expect(friend.partyFollowInfo.inSafetyRange).toBe(1);
  });

  it('runs the retreat script once a second from 25m on', () => {
    const friend = member('friend', 24);
    PartyManager.party = [member('player'), friend];
    step(5);
    friend.position.x = 25;
    expect(step()).toEqual(['k_hen_retreat friend']);
    expect([step(0.6), step(0.6), step(0.6)]).toEqual([[], ['k_hen_retreat friend'], []]);
  });
});

describe('how far the party sees', () => {
  it('goes with the lead, along with everyone already noticed', () => {
    const player = member('player'), friend = member('friend'), enemy = { id: 9 };
    player.perceptionList.push({ object: enemy, data: 1 }, { object: friend, data: 1 });
    friend.perceptionList.push({ object: { id: 10 }, data: 1 });
    PartyManager.party = [player, friend];
    PartyManager.UpdateLeaderSenses();
    expect([player.perceptionRange, friend.perceptionRange]).toEqual([ranges[12], ranges[11]]);

    PartyManager.SwitchLeaderAtIndex(1);
    PartyManager.UpdateLeaderSenses();
    expect([player.perceptionRange, friend.perceptionRange]).toEqual([ranges[11], ranges[12]]);
    expect(friend.perceptionList.map((entry: any) => entry.object)).toEqual([friend, enemy]);
    // The old leader looks around again at once.
    expect(player.perceptionList.map((entry: any) => entry.object)).toEqual([player]);
    expect(player.clearVisibleList).toHaveBeenCalledTimes(1);
  });
});
