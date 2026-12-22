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
    load(){} clearAllActions(){} loadScripts(){}
    loadModel(){ return new Promise(() => {}); }
  },
  createDefaultPartyFollowInfo: () => ({}),
}));
jest.mock('@engine/module/PlayerCharacter', () => ({
  PlayerCharacter: class {
    area: any; position = { copy: () => {} }; quaternion = { copy: () => {} };
    load(){} clearAllActions(){} loadScripts(){}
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

  test('a model load that resolves empty still finishes the spawn', async () => {
    const { Creature } = require('@engine/module/creature/Creature');
    const clone = () => ({ clone: () => ({}) });
    const area = { assignArea: jest.fn() };
    const old = { area, position: clone(), quaternion: clone(), isPlayer: false, destroy: () => {} } as any;
    PartyManager.NPCS[6] = { template: {} } as any;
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
    PartyManager.NPCS[1] = { template: new GFFObject() } as any;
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
    PartyManager.NPCS[1] = { template: new GFFObject() } as any;
    PartyManager.Player = character(missionNow);

    PartyManager.SwitchPlayerCharacter(-1);

    expect(PartyManager.NPCS[1].template).toBe(missionNow);
    expect(export_).toHaveBeenCalledWith(1, missionNow);
    expect(PartyManager.SwitchedPlayerNPC).toBe(-1);
    export_.mockRestore();
  });

  test('switching to the character already played changes nothing', () => {
    PartyManager.SwitchedPlayerNPC = -1;
    const pc = character(new GFFObject());
    PartyManager.Player = pc;

    expect(PartyManager.SwitchPlayerCharacter(-1)).toBe(pc);
    expect(pc.save).not.toHaveBeenCalled();
    expect(pc.destroy).not.toHaveBeenCalled();
  });
});
