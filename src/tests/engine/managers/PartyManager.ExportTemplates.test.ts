/**
 * Saving exports a template only for party NPCs that have one. An NPC who has
 * never joined has none, and saving must not warn about it.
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

import { PartyManager } from '@engine/managers/PartyManager';

describe('PartyManager.ExportPartyMemberTemplates', () => {
  afterEach(() => jest.restoreAllMocks());

  function setup(availableIndex: number){
    for(let i = 0; i < 12; i++){
      (PartyManager.NPCS as any)[i] = { available: i === availableIndex, canSelect: false };
    }
    (PartyManager as any).Puppets = [];
    jest.spyOn(PartyManager, 'ExportPlayerCharacter').mockResolvedValue(undefined as any);
    return jest.spyOn(console, 'warn').mockImplementation(() => {});
  }

  test('NPCs who have never joined save quietly', async () => {
    const warn = setup(-1);
    await PartyManager.ExportPartyMemberTemplates();
    expect(warn).not.toHaveBeenCalled();
  });

  test('an available NPC with no template still warns', async () => {
    const warn = setup(4);
    await PartyManager.ExportPartyMemberTemplates();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('[4]');
  });
});

describe('PartyManager.SavePartyMember', () => {
  afterEach(() => jest.restoreAllMocks());

  test('exports the template the member just saved, not the one it was loaded from', async () => {
    const { GFFObject } = require('@core/resource/GFFObject');
    const loaded = new GFFObject();
    const fresh = new GFFObject();
    const member: any = { npcId: 7, template: loaded, save(){ this.template = fresh; return fresh; } };
    (PartyManager.NPCS as any)[7] = { available: true, canSelect: true, template: loaded };
    (PartyManager as any).party = [member];
    const exp = jest.spyOn(PartyManager, 'ExportPartyMemberTemplate').mockResolvedValue(undefined as any);

    await PartyManager.SavePartyMember(7);

    expect((PartyManager.NPCS as any)[7].template).toBe(fresh);
    expect(exp).toHaveBeenCalledWith(7, fresh);
  });

  test('saves an NPC spawned outside the party (the healed Ebon Hawk crew)', async () => {
    const { GFFObject } = require('@core/resource/GFFObject');
    const { GameState } = require('@engine/runtime/GameState');
    const stale = new GFFObject();
    const healed = new GFFObject();
    const mission: any = { npcId: 6, save: () => healed };
    const gone: any = { npcId: 6, destroyed: true, save: () => stale };
    (PartyManager.NPCS as any)[6] = { available: true, canSelect: true, template: stale };
    (PartyManager as any).party = [];
    GameState.module = { area: { creatures: [gone, mission] } };
    const exp = jest.spyOn(PartyManager, 'ExportPartyMemberTemplate').mockResolvedValue(undefined as any);

    await PartyManager.SavePartyMember(6);

    expect((PartyManager.NPCS as any)[6].template).toBe(healed);
    expect(exp).toHaveBeenCalledWith(6, healed);
    GameState.module = undefined;
  });
});
