/**
 * TSL PARTYTABLE PT_SWOOP1..3 are DWORD fields that default to -1: they are
 * written as 0xFFFFFFFF and read back as -1 (no setValue OutOfBounds errors on
 * every module-transition save).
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

import { GameState } from '@engine/runtime/GameState';
import { PartyManager } from '@engine/managers/PartyManager';
import { GFFObject } from '@core/resource/GFFObject';

describe('PartyManager.Export TSL swoop upgrades', () => {
  afterEach(() => jest.restoreAllMocks());

  test('writes -1 swoop slots as unsigned DWORDs that load back as -1', async () => {
    (GameState as any).PartyManager = PartyManager;
    PartyManager.party = [];
    PartyManager.Player = undefined as any;
    for(let i = 0; i < 12; i++) (PartyManager.NPCS as any)[i] = { available: false, canSelect: false };
    PartyManager.SwoopUpgrade1 = -1;
    PartyManager.SwoopUpgrade2 = 3;
    PartyManager.SwoopUpgrade3 = -1;

    const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
    let written: GFFObject | undefined;
    jest.spyOn(GFFObject.prototype, 'export').mockImplementation(function(this: GFFObject, _p: any, cb: any){
      written = this;
      cb?.();
      return Promise.resolve() as any;
    });

    await PartyManager.Export('save');

    expect(errors.mock.calls.filter(c => String(c[0]).includes('OutOfBounds'))).toEqual([]);
    const root = written!.RootNode;
    expect(root.getFieldByLabel('PT_SWOOP1').getValue()).toBe(0xFFFFFFFF);
    expect(root.getFieldByLabel('PT_SWOOP2').getValue()).toBe(3);
    expect(root.getFieldByLabel('PT_SWOOP1').getValue() | 0).toBe(-1);
    expect(root.getFieldByLabel('PT_SWOOP3').getValue() | 0).toBe(-1);
  });
});
