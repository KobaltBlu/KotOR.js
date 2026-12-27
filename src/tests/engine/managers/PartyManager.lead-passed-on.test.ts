/**
 * However the lead changes hands, the new leader gets its own target back and
 * the party follows a trail that starts where the new leader stands.
 * @jest-environment node
 */
import { beforeEach, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { Vector3 } from '@math';
import { GameState } from '@engine/runtime/GameState';
import { PartyManager } from '@engine/managers/PartyManager';
import { partyFollowPath } from '@engine/pathfinding/PartyFollowPath';

const pm = PartyManager as any;
let player: any, bastila: any, carth: any;
let selected: unknown;
const ran: unknown[] = [];

beforeEach(() => {
  [player, bastila, carth] = [-1, 0, 2].map((npcId, i) => ({
    npcId, isPlayer: npcId < 0, position: new Vector3(i * 10, 0, 0), rotation: { z: 0 },
    combatData: {}, perceptionList: [] as unknown[], clearVisibleList: () => {},
  }));
  pm.party = [player, bastila, carth];
  pm.Player = player;
  pm.CurrentMembers = [];
  pm.RebuildPortraitOrder = () => {};
  selected = undefined;
  ran.length = 0;
  Object.assign(GameState as any, {
    PartyManager,
    module: undefined,
    CursorManager: { setReticleSelectedObject: (o: unknown) => { selected = o; } },
    NWScript: { Run: (name: string, on: unknown) => ran.push([name, on]) },
  });
  partyFollowPath.reset(player.position, 0);
});

it('gives the next leader its own target back', () => {
  const thug = { name: 'thug' }, droid = { name: 'droid' };
  bastila.combatData.lastAttackTarget = droid;
  PartyManager.SwitchLeaderAtIndex(1); // Bastila
  PartyManager.SwitchLeaderAtIndex(2); // back to the player, Bastila was on the droid
  player.combatData.lastAttackTarget = thug;
  PartyManager.ShiftLeader();
  expect(pm.party[0]).toBe(bastila);
  expect(selected).toBe(droid);
  PartyManager.SwitchLeaderAtIndex(2);
  expect(selected).toBe(thug);
});

it('starts the trail over where the next leader stands', () => {
  PartyManager.ShiftLeader();
  expect(partyFollowPath.count).toBe(1);
  expect(partyFollowPath.newest().x).toBe(bastila.position.x);
});

it('passes the lead straight to the player, not by way of the others', () => {
  PartyManager.SwitchLeaderAtIndex(1);
  ran.length = 0;
  PartyManager.HandLeadToPlayer();
  expect(pm.party).toEqual([player, bastila, carth]);
  expect(ran).toEqual([['k_hen_leadchng', player]]);
  expect(partyFollowPath.newest().x).toBe(player.position.x);
});
