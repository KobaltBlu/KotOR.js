/**
 * SwitchPlayerCharacter — the character switched in takes the old one's place
 * in its area, so it can find its room as it moves (TSL prologue: T3-M4).
 * @jest-environment node
 */
import { describe, expect, test, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { module: undefined as any, group: { party: { add: () => {} } } },
}));

jest.mock('@engine/module/Creature', () => ({
  Creature: class {
    area: any; position = { copy: () => {} }; quaternion = { copy: () => {} };
    load(){} clearAllActions(){} loadScripts(){}
    loadModel(){ return new Promise(() => {}); }
  },
  createDefaultPartyFollowInfo: () => ({}),
}));
jest.mock('@engine/module/PlayerCharacter', () => ({ PlayerCharacter: class {} }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: () => false }));
jest.mock('@engine/loaders', () => ({ ResourceLoader: {} }));
jest.mock('@core/filesystem/GameFileSystem', () => ({ GameFileSystem: {} }));
jest.mock('@engine/save/CurrentGame', () => ({ CurrentGame: {} }));
jest.mock('@engine/pathfinding/party-follow-path', () => ({ partyFollowPath: () => {} }));
jest.mock('@engine/pathfinding/open-walk-location', () => ({ findOpenWalkLocation: (): null => null }));
jest.mock('@engine/combat/attack-range', () => ({ getPathPersonalSpace: () => 0.5 }));

import { PartyManager } from '@engine/managers/PartyManager';

describe('PartyManager.SwitchPlayerCharacter', () => {
  test("the new character joins the old character's area", () => {
    const area = { assignArea: jest.fn((o: any) => { o.area = area; }) };
    const clone = () => ({ clone: () => ({}) });
    PartyManager.NPCS[8] = { template: {} } as any;
    PartyManager.Player = { area, position: clone(), quaternion: clone(), isPlayer: false, destroy: () => {} } as any;

    const t3 = PartyManager.SwitchPlayerCharacter(8) as any;

    expect(area.assignArea).toHaveBeenCalledWith(t3);
    expect(t3.area).toBe(area);
    expect(t3.npcId).toBe(8);
    expect(PartyManager.SwitchedPlayerNPC).toBe(8);
  });

  test('the new character is the player before its model has loaded', () => {
    const area = { assignArea: jest.fn() };
    const clone = () => ({ clone: () => ({}) });
    const destroy = jest.fn();
    const old = { area, position: clone(), quaternion: clone(), isPlayer: false, destroy } as any;
    PartyManager.NPCS[6] = { template: {} } as any;
    PartyManager.Player = old;
    PartyManager.party = [old];

    const mission = PartyManager.SwitchPlayerCharacter(6) as any;

    // The model promise never resolves in this test: everything below has
    // to be in place without it (the same script goes on to GetFirstPC).
    expect(PartyManager.party[0]).toBe(mission);
    expect(PartyManager.Player).toBe(mission);
    expect(destroy).toHaveBeenCalled();
  });
});
