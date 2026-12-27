/**
 * Recruiting a companion hands what they carry to the party, once.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { GFFObject } from '@core/resource/GFFObject';
import { GFFField } from '@core/resource/GFFField';
import { GFFStruct } from '@core/resource/GFFStruct';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { GameState } from '@engine/runtime/GameState';
import { PartyManager } from '@engine/managers/PartyManager';
import { InventoryManager } from '@engine/managers/InventoryManager';
import { ResourceLoader } from '@engine/loaders';

function companionFile(): GFFObject {
  const utc = new GFFObject();
  utc.FileType = 'UTC ';
  utc.RootNode.addField(new GFFField(GFFDataType.DWORD, 'Gold')).setValue(75);
  utc.RootNode.addField(new GFFField(GFFDataType.WORD, 'FactionID')).setValue(1);
  const items = utc.RootNode.addField(new GFFField(GFFDataType.LIST, 'ItemList'));
  const item = new GFFStruct(0);
  item.addField(new GFFField(GFFDataType.RESREF, 'InventoryRes')).setValue('g_w_vbroshort08');
  items.addChildStruct(item);
  return utc;
}

const value = (template: GFFObject, label: string) => template.RootNode.getFieldByLabel(label).getValue();

describe('recruiting a companion', () => {
  let acquired: any[];
  const before = { key: GameState.GameKey, inventory: GameState.InventoryManager, gold: PartyManager.Gold, player: PartyManager.Player };
  const playerFaction = { id: 0, addMember: jest.fn(), removeMember: jest.fn() };

  beforeEach(() => {
    acquired = [];
    GameState.GameKey = GameEngineType.KOTOR;
    GameState.InventoryManager = InventoryManager as any;
    jest.spyOn(InventoryManager, 'acquireItem').mockImplementation((item: any) => { acquired.push(item); return item; });
    jest.spyOn(PartyManager, 'ApplyAvailableCatchUp').mockImplementation(() => undefined as any);
    PartyManager.Gold = 100;
    PartyManager.Player = { faction: playerFaction } as any;
    PartyManager.NPCS[6] = { available: false, canSelect: false, template: undefined } as any;
  });
  afterEach(() => {
    jest.restoreAllMocks();
    GameState.GameKey = before.key;
    GameState.InventoryManager = before.inventory;
    PartyManager.Gold = before.gold;
    PartyManager.Player = before.player;
  });

  it('by template: credits and items go to the party and leave the companion', () => {
    jest.spyOn(ResourceLoader, 'loadCachedResource').mockReturnValue(companionFile().getExportBuffer() as any);

    expect(PartyManager.AddAvailableNPCByTemplate(6, 'p_mission')).toBe(true);

    expect(PartyManager.Gold).toBe(175);
    expect(acquired.map((item) => value(item, 'InventoryRes'))).toEqual(['g_w_vbroshort08']);
    const stored = PartyManager.NPCS[6].template;
    expect(value(stored, 'Gold')).toBe(0);
    expect(stored.RootNode.getFieldByLabel('ItemList').getChildStructs()).toHaveLength(0);
    expect(value(stored, 'FactionID')).toBe(0);
    expect(value(stored, 'MovementRate')).toBe(0);
  });

  it('by template: an already available companion or a bad slot changes nothing', () => {
    const load = jest.spyOn(ResourceLoader, 'loadCachedResource').mockReturnValue(companionFile().getExportBuffer() as any);
    const kept = companionFile();
    PartyManager.NPCS[6] = { available: true, canSelect: true, template: kept } as any;

    expect(PartyManager.AddAvailableNPCByTemplate(6, 'p_mission')).toBe(false);
    expect(PartyManager.AddAvailableNPCByTemplate(-1, 'p_mission')).toBe(false);
    expect(PartyManager.AddAvailableNPCByTemplate(PartyManager.MaxPartyCount, 'p_mission')).toBe(false);

    expect(PartyManager.NPCS[6].template).toBe(kept);
    expect(load).not.toHaveBeenCalled();
    expect([PartyManager.Gold, acquired.length]).toEqual([100, 0]);
  });

  it('by creature: the same, and they join the player\'s side at the player\'s pace', () => {
    const oldFaction = { id: 1, addMember: jest.fn(), removeMember: jest.fn() };
    const saved = new GFFObject();
    const item = { tag: 'g_w_vbroshort08' };
    const creature: any = {
      objectType: GameObjectType.GameObject | GameObjectType.Creature,
      gold: 30, inventory: [item], faction: oldFaction, walkRate: 7,
      handleAlignmentInfluence: jest.fn(), save: jest.fn(() => saved),
    };

    expect(PartyManager.AddAvailableNPCByObject(6, creature)).toBe(true);

    expect([PartyManager.Gold, creature.gold]).toEqual([130, 0]);
    expect([acquired, creature.inventory]).toEqual([[item], []]);
    expect([creature.faction, creature.walkRate]).toEqual([playerFaction, 0]);
    expect(oldFaction.removeMember).toHaveBeenCalledWith(creature);
    expect(PartyManager.NPCS[6].template).toBe(saved);
    expect(PartyManager.AddAvailableNPCByObject(6, creature)).toBe(false);
    expect(creature.save).toHaveBeenCalledTimes(1);
  });
});
