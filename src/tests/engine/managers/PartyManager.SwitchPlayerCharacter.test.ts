/**
 * SwitchPlayerCharacter — the character switched in takes the old one's place
 * in its area, so it can find its room as it moves (TSL prologue: T3-M4).
 * @jest-environment node
 */
import { describe, expect, test, jest, beforeEach } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { module: undefined as any, group: { party: { add: () => {} } } },
}));

jest.mock('@engine/module/creature/Creature', () => ({
  Creature: class {
    area: any; position = { copy: () => {} }; quaternion = { copy: () => {} };
    load(){} clearAllActions(){} loadScripts(){} getPortraitResRef(){ return ''; }
    loadModel(){ return new Promise(() => {}); }
  },
  createDefaultPartyFollowInfo: () => ({}),
}));
jest.mock('@engine/module/PlayerCharacter', () => ({
  PlayerCharacter: class {
    area: any; position = { copy: () => {} }; quaternion = { copy: () => {} };
    load(){} clearAllActions(){} loadScripts(){} getPortraitResRef(){ return ''; }
    loadModel(){ return new Promise(() => {}); }
  },
}));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: () => false }));
jest.mock('@engine/loaders', () => ({ ResourceLoader: {} }));
jest.mock('@core/filesystem/GameFileSystem', () => ({ GameFileSystem: {} }));
jest.mock('@engine/save/CurrentGame', () => ({ CurrentGame: {} }));
jest.mock('@engine/pathfinding/PartyFollowPath', () => ({ partyFollowPath: () => {} }));
jest.mock('@engine/pathfinding/openWalkLocation', () => ({ findOpenWalkLocation: (): null => null }));
jest.mock('@engine/combat/attackRange', () => ({ getPathPersonalSpace: () => 0.5 }));

import { PartyManager } from '@engine/managers/PartyManager';
import { GFFObject } from '@core/resource/GFFObject';

describe('PartyManager.SwitchPlayerCharacter', () => {
  beforeEach(() => { PartyManager.SwitchedPlayerNPC = -1; });

  test("the new character joins the old character's area", () => {
    const area = { assignArea: jest.fn((o: any) => { o.area = area; }) };
    const clone = () => ({ clone: () => ({}) });
    PartyManager.NPCS[8] = { available: true, template: {} } as any;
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
    PartyManager.NPCS[6] = { available: true, template: {} } as any;
    PartyManager.Player = old;
    PartyManager.party = [old];

    const mission = PartyManager.SwitchPlayerCharacter(6) as any;

    // The model promise never resolves in this test: everything below has
    // to be in place without it (the same script goes on to GetFirstPC).
    expect(PartyManager.party[0]).toBe(mission);
    expect(PartyManager.Player).toBe(mission);
    expect(destroy).toHaveBeenCalled();
  });

  test('a model load that resolves empty still finishes the spawn', async () => {
    const { Creature } = require('@engine/module/creature/Creature');
    const clone = () => ({ clone: () => ({}) });
    const area = { assignArea: jest.fn() };
    const old = { area, position: clone(), quaternion: clone(), isPlayer: false, destroy: () => {} } as any;
    PartyManager.NPCS[6] = { available: true, template: {} } as any;
    PartyManager.Player = old;
    const later = { userData: {} as any, hasCollision: false };
    const spawn = jest.fn();
    const proto = Creature.prototype as any;
    const before = { loadModel: proto.loadModel, onSpawn: proto.onSpawn };
    proto.loadModel = function(){ this.model = later; return Promise.resolve(null); };
    proto.onSpawn = spawn;
    const reset = jest.spyOn(PartyManager, 'resetFollowPath').mockImplementation(() => {});
    try {
      const mission = PartyManager.SwitchPlayerCharacter(6) as any;
      await Promise.resolve();
      await Promise.resolve();
      expect(spawn).toHaveBeenCalled();
      expect(later.userData.gameObject).toBe(mission);
      expect(later.hasCollision).toBe(true);
    } finally {
      proto.loadModel = before.loadModel;
      proto.onSpawn = before.onSpawn;
      reset.mockRestore();
    }
  });

  const character = (saved: any) => {
    const clone = () => ({ clone: () => ({}) });
    return { position: clone(), quaternion: clone(), save: jest.fn(() => saved), destroy: jest.fn() } as any;
  };

  test('leaving the real player keeps it as it is now, for switching back', () => {
    const stripped = new GFFObject();
    PartyManager.SwitchedPlayerNPC = -1;
    PartyManager.ActualPlayerTemplate = new GFFObject();
    PartyManager.NPCS[1] = { available: true, template: new GFFObject() } as any;
    const pc = character(stripped);
    PartyManager.Player = pc;

    PartyManager.SwitchPlayerCharacter(1);

    expect(pc.save).toHaveBeenCalled();
    expect(PartyManager.ActualPlayerTemplate).toBe(stripped);
  });

  test('switching back stores the NPC that was played in its slot', () => {
    const missionNow = new GFFObject();
    const export_ = jest.spyOn(PartyManager, 'ExportPartyMemberTemplate').mockResolvedValue(undefined as any);
    PartyManager.SwitchedPlayerNPC = 1;
    PartyManager.ActualPlayerTemplate = new GFFObject();
    PartyManager.NPCS[1] = { available: true, template: new GFFObject() } as any;
    PartyManager.Player = character(missionNow);

    PartyManager.SwitchPlayerCharacter(-1);

    expect(PartyManager.NPCS[1].template).toBe(missionNow);
    expect(export_).toHaveBeenCalledWith(1, missionNow);
    expect(PartyManager.SwitchedPlayerNPC).toBe(-1);
    export_.mockRestore();
  });

  // TSL's Czerka offices: B4-D4 goes from area to area alone, then two companions rejoin the player.
  test('back from a companion who has travelled, two companions can join again', () => {
    jest.spyOn(PartyManager, 'ExportPartyMemberTemplate').mockResolvedValue(undefined as any);
    jest.spyOn(PartyManager, 'SaveSpawnedMembers').mockResolvedValue(undefined as any);
    jest.spyOn(PartyManager, 'AddCreatureToParty').mockImplementation((slot = 0) => {
      PartyManager.CurrentMembers.push({ isLeader: false, memberID: slot });
    });
    for(const slot of [0, 1, 6]) PartyManager.NPCS[slot] = { available: true, template: new GFFObject() } as any;
    PartyManager.SwitchedPlayerNPC = 1;
    PartyManager.ActualPlayerTemplate = new GFFObject();
    const droid = character(new GFFObject());
    droid.npcId = 1;
    PartyManager.Player = droid;
    PartyManager.party = [droid];
    PartyManager.CurrentMembers = [];
    try {
      PartyManager.Save();
      PartyManager.SwitchPlayerCharacter(-1);

      expect(PartyManager.CurrentMembers).toEqual([]);
      expect([PartyManager.JoinParty(0, {} as any), PartyManager.JoinParty(6, {} as any)]).toEqual([true, true]);
      expect(PartyManager.CurrentMembers.map((member) => member.memberID)).toEqual([0, 6]);
    } finally {
      jest.restoreAllMocks();
      PartyManager.CurrentMembers = [];
    }
  });

  test('switching to the character already played changes nothing', () => {
    PartyManager.SwitchedPlayerNPC = -1;
    const pc = character(new GFFObject());
    PartyManager.Player = pc;

    expect(PartyManager.SwitchPlayerCharacter(-1)).toBe(pc);
    expect(pc.save).not.toHaveBeenCalled();
    expect(pc.destroy).not.toHaveBeenCalled();
  });

  test('a companion who is not available can not be played', () => {
    const pc = character(new GFFObject());
    PartyManager.Player = pc;
    PartyManager.party = [pc];
    PartyManager.NPCS[2] = { available: false, template: new GFFObject() } as any;

    expect(PartyManager.SwitchPlayerCharacter(2)).toBeUndefined();
    expect(PartyManager.Player).toBe(pc);
    expect(PartyManager.SwitchedPlayerNPC).toBe(-1);
    expect(pc.destroy).not.toHaveBeenCalled();
  });

  test('a companion standing in the area takes over as they are, and the rest leave', () => {
    const pc = character(new GFFObject());
    const other = { npcId: 4 } as any;
    const area = { creatures: [] as any[] };
    const companion = {
      npcId: 2, area, currentHP: 7, position: { x: 12 },
      container: { removeFromParent: jest.fn() }, getPortraitResRef: () => '',
    } as any;
    area.creatures.push(companion);
    PartyManager.Player = pc;
    PartyManager.party = [pc, other];
    PartyManager.NPCS[2] = { available: true, template: new GFFObject() } as any;
    const live = jest.spyOn(PartyManager, 'GetLiveNPCObject').mockReturnValue(companion);
    const leave = jest.spyOn(PartyManager, 'RemovePartyMemberCreature').mockImplementation((pm: any) => {
      PartyManager.party = PartyManager.party.filter((o) => o !== pm);
      return true;
    });
    const reset = jest.spyOn(PartyManager, 'resetFollowPath').mockImplementation(() => {});
    try {
      expect(PartyManager.SwitchPlayerCharacter(2)).toBe(companion);
      expect(PartyManager.Player).toBe(companion);
      expect(PartyManager.party).toEqual([companion]);
      expect(leave).toHaveBeenCalledWith(other);
      expect([companion.currentHP, companion.position.x]).toEqual([7, 12]);
      expect(area.creatures).toEqual([]);
      expect(pc.destroy).toHaveBeenCalled();
    } finally {
      live.mockRestore(); leave.mockRestore(); reset.mockRestore();
    }
  });
});
