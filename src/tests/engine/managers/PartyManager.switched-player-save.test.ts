/**
 * A save made while the player character is switched to an NPC (TSL's
 * prologue as T3-M4) keeps that NPC in PT_CONTROLLED_NPC and the real player
 * in pc.utc. Loading it must remember the switch: otherwise the next save
 * leaves out pc.utc and the prologue ending switches "back" to T3-M4.
 * @jest-environment node
 */
import { describe, expect, test, jest, afterEach } from '@jest/globals';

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
import { GFFField } from '@core/resource/GFFField';
import { GFFDataType } from '@core/enums/resource/GFFDataType';

function templateWithTag(tag: string): GFFObject {
  const gff = new GFFObject();
  gff.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, 'Tag')).setValue(tag);
  return gff;
}

function resetParty(){
  (GameState as any).PartyManager = PartyManager;
  PartyManager.party = [];
  PartyManager.Player = undefined as any;
  PartyManager.MaxPartyCount = 12;
  for(let i = 0; i < 12; i++) (PartyManager.NPCS as any)[i] = { available: false, canSelect: false };
  PartyManager.SwitchedPlayerNPC = -1;
  PartyManager.ControlledNPC = -1;
  PartyManager.PlayerTemplate = undefined as any;
}

describe('PartyManager switched player across a save', () => {
  afterEach(() => jest.restoreAllMocks());

  test('the save names the NPC the player character is switched to', async () => {
    resetParty();
    PartyManager.SwitchedPlayerNPC = 8;
    jest.spyOn(console, 'error').mockImplementation(() => {});
    let written: GFFObject | undefined;
    jest.spyOn(GFFObject.prototype, 'export').mockImplementation(function(this: GFFObject, _p: any, cb: any){
      if(this.RootNode.hasField('PT_CONTROLLED_NPC')) written = this;
      cb?.();
      return Promise.resolve() as any;
    });

    await PartyManager.Export('save');

    expect(written!.RootNode.getFieldByLabel('PT_CONTROLLED_NPC').getValue()).toBe(8);
  });

  test('loading a save with pc.utc restores the switch', () => {
    resetParty();
    PartyManager.ControlledNPC = 8;
    PartyManager.ResolveSwitchedPlayerFromSave(true);
    expect(PartyManager.SwitchedPlayerNPC).toBe(8);
    expect(PartyManager.ControlledNPC).toBe(-1);
  });

  test('an older save is matched by the saved player tag', () => {
    resetParty();
    (PartyManager.NPCS as any)[8].template = templateWithTag('T3M4');
    PartyManager.PlayerTemplate = templateWithTag('t3m4');
    PartyManager.ResolveSwitchedPlayerFromSave(true);
    expect(PartyManager.SwitchedPlayerNPC).toBe(8);
  });

  test('a save without pc.utc is not switched', () => {
    resetParty();
    PartyManager.ControlledNPC = 1;
    (PartyManager.NPCS as any)[8].template = templateWithTag('t3m4');
    PartyManager.PlayerTemplate = templateWithTag('t3m4');
    PartyManager.ResolveSwitchedPlayerFromSave(false);
    expect(PartyManager.SwitchedPlayerNPC).toBe(-1);
    expect(PartyManager.ControlledNPC).toBe(-1);
  });

  test('a companion who only leads the party is not stored as a switch', async () => {
    resetParty();
    PartyManager.Player = { npcId: -1 } as any;
    PartyManager.party = [{ npcId: 0, getName: () => 'Atton' }, PartyManager.Player] as any;
    jest.spyOn(console, 'error').mockImplementation(() => {});
    let written: GFFObject | undefined;
    jest.spyOn(GFFObject.prototype, 'export').mockImplementation(function(this: GFFObject, _p: any, cb: any){
      if(this.RootNode.hasField('PT_CONTROLLED_NPC')) written = this;
      cb?.();
      return Promise.resolve() as any;
    });

    await PartyManager.Export('save');

    expect(written!.RootNode.getFieldByLabel('PT_CONTROLLED_NPC').getValue()).toBe(-1);
    expect(PartyManager.ControlledNPC).toBe(-1);
  });

  test('an older save that stored the leading companion is not read as a switch', () => {
    resetParty();
    PartyManager.ControlledNPC = 0;
    (PartyManager.NPCS as any)[0].template = templateWithTag('atton');
    PartyManager.PlayerTemplate = templateWithTag('');
    PartyManager.ResolveSwitchedPlayerFromSave(true);
    expect(PartyManager.SwitchedPlayerNPC).toBe(-1);
    expect(PartyManager.ControlledNPC).toBe(-1);
  });
});
