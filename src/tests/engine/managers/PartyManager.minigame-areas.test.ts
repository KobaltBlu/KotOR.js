/**
 * Swoop races and turret fights have nobody of the party in the area. The
 * companions along are still in the party when it is over, and in saves made
 * on the way.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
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
  },
}));
jest.mock('@engine/module/creature/Creature', () => ({ Creature: class {}, createDefaultPartyFollowInfo: () => ({}) }));
jest.mock('@engine/module/PlayerCharacter', () => ({ PlayerCharacter: class {} }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: () => false }));
jest.mock('@engine/loaders', () => ({ ResourceLoader: {} }));
jest.mock('@core/filesystem/GameFileSystem', () => ({ GameFileSystem: {} }));
jest.mock('@engine/save/CurrentGame', () => ({ CurrentGame: {} }));
jest.mock('@engine/pathfinding/PartyFollowPath', () => ({ partyFollowPath: { reset: jest.fn() } }));
jest.mock('@engine/pathfinding/openWalkLocation', () => ({ findOpenWalkLocation: (): null => null }));
jest.mock('@engine/combat/attackRange', () => ({ getPathPersonalSpace: () => 0.5 }));

import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { PartyManager } from '@engine/managers/PartyManager';
import { GFFObject } from '@core/resource/GFFObject';

const CARTH = 2;
const HK47 = 3;

/** The members a save lists, as [id, leads]. */
async function exported(): Promise<number[][]> {
  let written: GFFObject | undefined;
  jest.spyOn(GFFObject.prototype, 'export').mockImplementation(function(this: GFFObject, _path: any, done: any){
    written = this;
    done?.();
    return Promise.resolve() as any;
  });
  await PartyManager.Export('save');
  const root = new GFFObject(written!.getExportBuffer()).RootNode;
  const members = root.getFieldByLabel('PT_MEMBERS').getChildStructs();
  expect(root.getFieldByLabel('PT_NUM_MEMBERS').getValue()).toBe(members.length);
  return members.map((m) => ['PT_MEMBER_ID', 'PT_IS_LEADER'].map((label) => m.getFieldByLabel(label).getValue()));
}

describe.each([['KotOR', GameEngineType.KOTOR], ['TSL', GameEngineType.TSL]] as const)('%s', (_name, game) => {
  beforeEach(() => {
    Object.assign(GameState as any, { GameKey: game, PartyManager });
    for(let i = 0; i < 12; i++) (PartyManager.NPCS as any)[i] = { available: false, canSelect: false };
    PartyManager.NPCS[CARTH].available = PartyManager.NPCS[HK47].available = true;
    PartyManager.SwitchedPlayerNPC = -1;
    PartyManager.CurrentMembers = [{ isLeader: false, memberID: CARTH }, { isLeader: true, memberID: HK47 }];
    PartyManager.Player = { npcId: -1 } as any;
    PartyManager.party = [];
  });
  afterEach(() => jest.restoreAllMocks());

  test('leaving a swoop race keeps the companions along', () => {
    PartyManager.Save();
    expect(PartyManager.CurrentMembers).toEqual([
      { isLeader: false, memberID: CARTH }, { isLeader: true, memberID: HK47 },
    ]);
  });

  test('a companion lost meanwhile does not come back', () => {
    PartyManager.NPCS[CARTH].available = false;
    PartyManager.Save();
    expect(PartyManager.CurrentMembers).toEqual([{ isLeader: true, memberID: HK47 }]);
  });

  test('a save made there still lists them', async () => {
    expect(await exported()).toEqual([[CARTH, 0], [HK47, 1]]);
  });

  test('anywhere else the party that stands there counts', async () => {
    PartyManager.party = [PartyManager.Player, { npcId: HK47 } as any];
    expect(await exported()).toEqual([[HK47, 0]]);
  });

  test('members are listed in the order they joined, whoever leads', async () => {
    PartyManager.party = [{ npcId: HK47 } as any, PartyManager.Player, { npcId: CARTH } as any];
    expect(await exported()).toEqual([[CARTH, 0], [HK47, 1]]);
  });
});
