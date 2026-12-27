/**
 * A new game, and the start of every load, begins with an empty party table:
 * nothing from the game that was running carries over. Companions sent away on
 * the party screen keep what they were wearing.
 * @jest-environment node
 */
import { describe, expect, test, jest, beforeEach, afterEach } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    GameKey: 'TSL',
    GameObjectManager: { GetNextPlayerId: () => 0x7fffffff },
    SWRuleSet: { creatureAppearances: [] as any[], spells: [] as any[], expTable: { expList: [] as any[] }, baseItems: [] as any[] },
    Planetary: { SaveStruct: () => new (require('@core/resource/GFFStruct').GFFStruct)() },
    JournalManager: { Entries: [] as any[], SortOrder: 0 },
    PazaakManager: { Cards: new Map(), PlayerSideDeck: new Map() },
    DialogMessageManager: { Entries: [] as any[] },
    FeedbackMessageManager: { Entries: [] as any[] },
    TwoDAManager: { datatables: new Map() },
    TutorialWindowTracker: {},
    time: 0,
    module: undefined as any,
  },
}));

jest.mock('@engine/module/creature/Creature', () => ({
  Creature: class {},
  createDefaultPartyFollowInfo: () => ({}),
}));
jest.mock('@engine/module/PlayerCharacter', () => ({ PlayerCharacter: class {} }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: () => false }));
jest.mock('@engine/loaders', () => ({ ResourceLoader: {} }));
jest.mock('@core/filesystem/GameFileSystem', () => ({ GameFileSystem: {} }));
jest.mock('@engine/save/CurrentGame', () => ({ CurrentGame: {} }));
jest.mock('@engine/pathfinding/PartyFollowPath', () => ({
  partyFollowPath: Object.assign(() => {}, { reset: jest.fn() }),
}));
jest.mock('@engine/pathfinding/openWalkLocation', () => ({ findOpenWalkLocation: (): null => null }));
jest.mock('@engine/combat/attackRange', () => ({ getPathPersonalSpace: () => 0.5 }));

import { GameState } from '@engine/runtime/GameState';
import { PartyManager } from '@engine/managers/PartyManager';
import { GFFObject } from '@core/resource/GFFObject';
import { Planetary } from '@engine/world/Planetary';
import { JournalManager } from '@engine/managers/JournalManager';
import { PazaakManager } from '@engine/managers/PazaakManager';
import { InventoryManager } from '@engine/managers/InventoryManager';
import { GFFField } from '@core/resource/GFFField';
import { GFFDataType } from '@core/enums/resource/GFFDataType';

/** Leave behind the state of a game well under way. */
function playedGame(gameKey: 'KOTOR' | 'TSL'){
  Object.assign(GameState as any, {
    GameKey: gameKey, PartyManager, Planetary, JournalManager, PazaakManager, InventoryManager,
    SOLOMODE: true, time: 5000,
  });
  Planetary.planets = Array.from({ length: 16 }, () => ({ enabled: true, selectable: true })) as any;
  Planetary.selectedIndex = 3;
  JournalManager.Entries = [{}, {}] as any;
  InventoryManager.inventory.push({} as any, {} as any);
  for(let i = 0; i < 12; i++) PazaakManager.Cards.set(i, { card: i, count: 4 });
  PazaakManager.PlayerSideDeck.set(0, 5);
  PartyManager.MaxPartyCount = 12;
  for(let i = 0; i < 12; i++){
    (PartyManager.NPCS as any)[i] = { available: true, canSelect: false, template: {} };
    PartyManager.InfluenceMap.set(i, 80);
  }
  Object.assign(PartyManager, {
    Gold: 5245, XPPool: 9000, ChemicalCount: 9, ComponentCount: 59, CheatUsed: true,
    CurrentMembers: [{ isLeader: true, memberID: 2 }], ControlledNPC: 0, SwitchedPlayerNPC: 8,
    SwoopUpgrade1: 3, DisableMap: true, ShowReturnToEbonHawk: false,
    party: [{}], Player: {}, PlayerTemplate: {}, ActualPlayerTemplate: {}, PortraitOrder: ['po_x'],
  });
}

function expectEmptyTable(companions: number){
  expect(PartyManager.Gold).toBe(0);
  expect(PartyManager.XPPool).toBe(0);
  expect([PartyManager.ChemicalCount, PartyManager.ComponentCount]).toEqual([0, 0]);
  expect(PartyManager.CheatUsed).toBe(false);
  expect(PartyManager.CurrentMembers).toEqual([]);
  expect([PartyManager.ControlledNPC, PartyManager.SwitchedPlayerNPC]).toEqual([-1, -1]);
  expect(PartyManager.MaxPartyCount).toBe(companions);
  for(let i = 0; i < companions; i++){
    expect(PartyManager.NPCS[i]).toEqual({ available: false, canSelect: true, spawned: false });
    expect(PartyManager.InfluenceMap.get(i)).toBe(-1);
  }
  expect(PartyManager.SwoopUpgrade1).toBe(0);
  expect(PartyManager.DisableMap).toBe(false);
  expect(PartyManager.ShowReturnToEbonHawk).toBe(true);
  expect(GameState.SOLOMODE).toBe(false);
  expect(JournalManager.Entries).toEqual([]);
  expect(Planetary.planets.some((p) => p.enabled || p.selectable)).toBe(false);
  expect(Planetary.selectedIndex).toBe(-1);
  expect(PazaakManager.PlayerSideDeck.get(0)).toBe(-1);
}

const cardCounts = () => Array.from({ length: 12 }, (_, i) => PazaakManager.Cards.get(i)!.count);

describe('PartyManager.ResetForNewGame', () => {
  test('K1: nothing carries over, and two each of the first five Pazaak cards', () => {
    playedGame('KOTOR');
    PartyManager.ResetForNewGame();
    expectEmptyTable(9);
    expect(cardCounts()).toEqual([2, 2, 2, 2, 2, 0, 0, 0, 0, 0, 0, 0]);
    expect(InventoryManager.inventory).toEqual([]);
    expect(PartyManager.party).toEqual([]);
    expect(PartyManager.Player).toBeUndefined();
    expect(PartyManager.PortraitOrder).toEqual([]);
    expect(GameState.time).toBe(0);
  });

  test('TSL: nothing carries over, and one each of the first ten Pazaak cards', () => {
    playedGame('TSL');
    PartyManager.ResetForNewGame();
    expectEmptyTable(12);
    expect(cardCounts()).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0]);
  });
});

test('a first change of influence counts from 50', () => {
  playedGame('TSL');
  const told = jest.spyOn(PartyManager, 'notifyInfluenceChange').mockImplementation(() => {});
  const change = (delta: number) => {
    told.mockClear();
    PartyManager.InfluenceMap.set(3, -1);
    PartyManager.modifyInfluence(3, delta);
    return [PartyManager.getInfluence(3), ...told.mock.calls.map((call) => call[1])];
  };
  expect([change(-8), change(8), change(0)]).toEqual([[42, false], [58, true], [50]]);
  told.mockRestore();
});

describe('PartyManager.Load', () => {
  test('console cheats stay on', async () => {
    playedGame('TSL');
    jest.spyOn(console, 'log').mockImplementation(() => {});
    const cheats = { turboEnabled: true, infiniteUses: true, cheatRevealMap: true, danceDanceMalak: true };
    Object.assign(GameState, cheats);
    const gff = new GFFObject();
    gff.RootNode.addField(new GFFField(GFFDataType.DWORD, 'PT_GOLD')).setValue(12);
    await PartyManager.Load(gff);
    expect(GameState).toMatchObject(cheats);
    jest.restoreAllMocks();
  });

  test('a table that holds little does not keep the running game\'s values', async () => {
    playedGame('TSL');
    jest.spyOn(console, 'log').mockImplementation(() => {});
    const gff = new GFFObject();
    gff.RootNode.addField(new GFFField(GFFDataType.DWORD, 'PT_GOLD')).setValue(12);
    await PartyManager.Load(gff);
    expect(PartyManager.Gold).toBe(12);
    PartyManager.Gold = 0;
    expectEmptyTable(12);
    // The creatures of the running module are not the table's to drop.
    expect(PartyManager.party).toHaveLength(1);
    jest.restoreAllMocks();
  });
});

describe('companions leaving the party', () => {
  const companion = (npcId: number) => {
    const c: any = { npcId, worn: 'visor', isPM: true, destroy: jest.fn(), clearAllEffects: jest.fn(), getPortraitResRef: () => 'po' };
    c.save = jest.fn(() => {
      const gff = new GFFObject();
      gff.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, 'Worn')).setValue(c.worn);
      return gff;
    });
    return c;
  };
  const worn = (npcId: number) => (PartyManager.NPCS as any)[npcId].template?.RootNode?.getFieldByLabel?.('Worn')?.getValue();
  let atton: any, kreia: any;

  beforeEach(() => {
    playedGame('KOTOR');
    PartyManager.ResetTable();
    jest.spyOn(PartyManager as any, 'ExportPartyMemberTemplate').mockImplementation(async () => {});
    atton = companion(0); kreia = companion(6);
    for(const c of [atton, kreia]) (PartyManager.NPCS as any)[c.npcId].available = true;
    PartyManager.Player = { npcId: -1, getPortraitResRef: () => 'pc' } as any;
    PartyManager.party = [PartyManager.Player, atton, kreia];
    PartyManager.CurrentMembers = [{ isLeader: false, memberID: 0 }, { isLeader: false, memberID: 6 }];
  });
  afterEach(() => jest.restoreAllMocks());

  test('opening the party screen stores every companion in the area', async () => {
    atton.worn = 'headband';
    await PartyManager.SaveSpawnedMembers();
    expect([worn(0), worn(6)]).toEqual(['headband', 'visor']);
  });

  test('TSL stores a companion again as they leave, without temporary effects', () => {
    GameState.GameKey = 'TSL' as any;
    atton.worn = 'headband';
    PartyManager.RemoveNPCById(0);
    expect(worn(0)).toBe('headband');
    expect(atton.clearAllEffects.mock.invocationCallOrder[0]).toBeLessThan(atton.save.mock.invocationCallOrder[0]);
  });

  test('K1 clears the effects of a companion who leaves', () => {
    PartyManager.RemoveNPCById(0);
    expect(atton.clearAllEffects).toHaveBeenCalled();
    expect(atton.save).not.toHaveBeenCalled();
  });

  test('solo mode ends when the last companion leaves', () => {
    GameState.SOLOMODE = true;
    PartyManager.RemoveNPCById(0);
    expect(GameState.SOLOMODE).toBe(true);
    PartyManager.RemoveNPCById(6);
    expect(GameState.SOLOMODE).toBe(false);
  });
});
