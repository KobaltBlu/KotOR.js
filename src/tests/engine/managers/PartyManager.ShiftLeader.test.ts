/**
 * The change-character key hands the lead to the next party member and tells
 * the open menu, so it shows the character it now acts on.
 * @jest-environment node
 */
import { expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { PartyManager } from '@engine/managers/PartyManager';

it('announces the new leader when the lead shifts', () => {
  const pm = PartyManager as any;
  const [player, bastila, carth] = [-1, 0, 2].map((npcId) => ({ npcId, clearVisibleList: () => {} }));
  pm.party = [player, bastila, carth];
  pm.CurrentMembers = [];
  pm.RebuildPortraitOrder = () => {};
  pm.resetFollowPath = () => {};
  const shown: unknown[] = [];
  PartyManager.AddEventListener('change', () => shown.push(PartyManager.party[0]));
  PartyManager.ShiftLeader();
  PartyManager.ShiftLeader();
  expect(shown).toEqual([bastila, carth]);
});
