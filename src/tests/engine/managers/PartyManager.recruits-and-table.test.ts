/**
 * Recruiting, sending away and spawning companions, and what the party table
 * keeps of it all, as both games have it.
 * @jest-environment node
 */
import { beforeEach, afterEach, describe, expect, jest, test } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/module/creature/Creature', () => ({
  Creature: class {},
  createDefaultPartyFollowInfo: () => ({}),
}));
jest.mock('@engine/module/PlayerCharacter', () => ({ PlayerCharacter: class {} }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: (o: any) => !!o?.isTestCreature }));
const mockTemplates = new Map<string, Uint8Array>();
jest.mock('@engine/loaders', () => ({
  ResourceLoader: { loadCachedResource: (_type: number, resref: string) => mockTemplates.get(resref) },
}));
jest.mock('@core/filesystem/GameFileSystem', () => ({ GameFileSystem: {} }));
jest.mock('@engine/save/CurrentGame', () => ({ CurrentGame: {} }));
jest.mock('@engine/pathfinding/PartyFollowPath', () => ({
  partyFollowPath: Object.assign(() => {}, { reset: jest.fn() }),
}));
const mockFindOpen = jest.fn((_area: any, wanted: any, out: any, _options: any) => {
  out.set(wanted.x + 1, wanted.y, 0);
  return true;
});
jest.mock('@engine/pathfinding/openWalkLocation', () => ({
  findOpenWalkLocation: (area: any, wanted: any, out: any, options: any) => mockFindOpen(area, wanted, out, options),
}));
jest.mock('@engine/combat/attackRange', () => ({ getPathPersonalSpace: () => 0.5 }));

import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine';
import { PartyManager } from '@engine/managers/PartyManager';
import { Planetary } from '@engine/world/Planetary';
import { PazaakManager } from '@engine/managers/PazaakManager';
import { StatusSummaryState, StatusUpdate } from '@engine/rules/StatusSummary';
import { GFFObject } from '@core/resource/GFFObject';
import { GFFField } from '@core/resource/GFFField';
import { GFFStruct } from '@core/resource/GFFStruct';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { Vector3 } from '@math';

const { KOTOR, TSL } = GameEngineType;

function start(game: GameEngineType){
  const summary = { state: new StatusSummaryState(), Reset(){ this.state = new StatusSummaryState(); } };
  Object.assign(GameState as any, {
    GameKey: game, PartyManager, PazaakManager, StatusSummaryManager: summary,
    GameObjectManager: { GetNextPlayerId: () => 0x7fffffff },
    SWRuleSet: { baseItems: [{ costMultiplier: 1 }, { costMultiplier: 0.5 }, { costMultiplier: 1 }] },
    Planetary,
    JournalManager: { Entries: [], SortOrder: 0, ClearEntries: () => {} },
    DialogMessageManager: { Entries: [], ClearEntries: () => {} },
    FeedbackMessageManager: { Entries: [], ClearEntries: () => {} },
    TwoDAManager: { datatables: new Map([['npc', { rows: {} }]]) },
    GlobalVariableManager: { SetGlobalNumber: () => {} },
    TutorialWindowTracker: {}, time: 0, module: undefined, iniConfig: undefined,
  });
  Planetary.planets = Array.from({ length: 16 }, () => ({ enabled: false, selectable: false })) as any;
  PartyManager.party = [];
  PartyManager.Player = undefined as any;
  PartyManager.MaxPartyCount = game === TSL ? 12 : 9;
  for(let i = 0; i < 12; i++) (PartyManager.NPCS as any)[i] = { available: false, canSelect: true, spawned: false };
  PartyManager.CheatUsed = false;
  PartyManager.SetPlayedSeconds(0);
  PartyManager.XPPool = 0;
  Object.assign(PartyManager, { DisableMap: false, DisableHealthRegen: false, ForfeitConditions: 0, LastForfeitViolation: 0 });
  PazaakManager.ResetCollection();
  return summary;
}

function utc(level: number, experience: number): GFFObject {
  const gff = new GFFObject();
  gff.FileType = 'UTC ';
  gff.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, 'Tag')).setValue('carth');
  gff.RootNode.addField(new GFFField(GFFDataType.DWORD, 'Experience')).setValue(experience);
  const entry = new GFFStruct(2);
  entry.addField(new GFFField(GFFDataType.SHORT, 'ClassLevel')).setValue(level);
  gff.RootNode.addField(new GFFField(GFFDataType.LIST, 'ClassList')).addChildStruct(entry);
  return gff;
}
const templateValue = (slot: number, label: string) =>
  PartyManager.NPCS[slot].template!.RootNode.getFieldByLabel(label).getValue();

/** A companion standing in the area. */
function creature(experience = 0, joiningXP = 0): any {
  return {
    isTestCreature: true, id: 5, tag: 'carth', position: new Vector3(9, 9, 0), experience, joiningXP, effects: [],
    getTag(){ return this.tag; },
    getXP(){ return this.experience; },
    addXP(v: number){ this.experience += v; },
    canLevelUp: () => false,
    clearAllActions: jest.fn(),
    setPosition(p: Vector3){ this.position.copy(p); },
    setFacing: jest.fn(), getFacing: () => 0, getCurrentRoom: jest.fn(),
    handleAlignmentInfluence: jest.fn(),
    save(){ return utc(3, this.experience); },
  };
}

async function exported(): Promise<GFFObject> {
  let written: GFFObject | undefined;
  jest.spyOn(GFFObject.prototype, 'export').mockImplementation(function(this: GFFObject, _p: any, cb: any){
    written = this;
    cb?.();
    return Promise.resolve() as any;
  });
  await PartyManager.Export('save');
  return new GFFObject(written!.getExportBuffer());
}
const entries = (gff: GFFObject, label: string) => gff.RootNode.getFieldByLabel(label).getChildStructs();

beforeEach(() => {
  mockTemplates.clear();
  mockTemplates.set('p_carth', utc(3, 0).getExportBuffer());
  mockFindOpen.mockClear();
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe.each([['K1', KOTOR, 9], ['TSL', TSL, 12]] as const)('%s companions', (_name, game, slots) => {
  beforeEach(() => { start(game); });

  test('recruiting one who is available, or a slot the game lacks, does nothing', () => {
    expect(PartyManager.AddAvailableNPCByTemplate(2, 'p_carth')).toBe(true);
    const first = PartyManager.NPCS[2].template;
    expect(PartyManager.AddAvailableNPCByTemplate(2, 'p_carth')).toBe(false);
    expect(PartyManager.AddAvailableNPCByObject(2, creature())).toBe(false);
    expect(PartyManager.NPCS[2].template).toBe(first);
    expect(PartyManager.AddAvailableNPCByTemplate(slots, 'p_carth')).toBe(false);
    expect(PartyManager.AddAvailableNPCByObject(-1, creature())).toBe(false);
  });

  test('the selection is only set while available, and outlives leaving and returning', () => {
    PartyManager.SetSelectable(2, false);
    expect(PartyManager.NPCS[2].canSelect).toBe(true);
    PartyManager.AddAvailableNPCByTemplate(2, 'p_carth');
    PartyManager.SetSelectable(2, false);
    expect(PartyManager.RemoveAvailableNPC(2)).toBe(true);
    expect(PartyManager.RemoveAvailableNPC(2)).toBe(false);
    expect(PartyManager.GetNPCSelectability(2)).toBe(game === TSL ? -1 : 255);
    PartyManager.AddAvailableNPCByTemplate(2, 'p_carth');
    expect(PartyManager.GetNPCSelectability(2)).toBe(0);
  });

  test('one who was selectable when removed still is on their return', () => {
    PartyManager.AddAvailableNPCByTemplate(2, 'p_carth');
    PartyManager.RemoveAvailableNPC(2);
    PartyManager.AddAvailableNPCByTemplate(2, 'p_carth');
    expect(PartyManager.GetNPCSelectability(2)).toBe(1);
  });

  describe('spawning a companion who is in the area', () => {
    const wanted = new Vector3(3, 4, 0);
    const spawn = (inRoom: boolean) => {
      const live = creature();
      const face = { pointInFace2d: () => inRoom };
      const area: any = { rooms: [{ collisionManager: { walkmesh: { walkableFaces: [face] } } }] };
      live.area = area;
      PartyManager.NPCS[2].available = true;
      PartyManager.NPCS[2].gameObject = live;
      jest.spyOn(PartyManager, 'GetLiveNPCObject').mockReturnValue(live);
      PartyManager.SpawnNPC(2, { area, position: wanted, getFacing: () => 1 } as any);
      return live;
    };

    test('uses the nearest free spot within 20 m', () => {
      const live = spawn(true);
      expect(live.position.toArray()).toEqual([4, 4, 0]);
      expect(mockFindOpen.mock.calls[0][3]).toEqual({ radius: 20, owner: live });
    });

    test('does not search around a point outside every room', () => {
      spawn(false);
      expect(mockFindOpen).not.toHaveBeenCalled();
    });
  });
});

describe('experience of a recruit', () => {
  test('K1 notes the joining experience and pays nothing until they spawn', () => {
    start(KOTOR);
    PartyManager.XPPool = 1000;
    PartyManager.AddAvailableNPCByTemplate(2, 'p_carth');
    expect([templateValue(2, 'Experience'), templateValue(2, 'JoiningXP')]).toEqual([0, 2000]);

    const carth = creature(0, 2000);
    PartyManager.ApplySpawnCatchUp(carth, 2);
    expect(carth.experience).toBe(3000);
    PartyManager.ApplySpawnCatchUp(carth, 2);
    expect(carth.experience).toBe(3000);
  });

  test('K1: a template that comes with experience is not paid the whole pool again', () => {
    start(KOTOR);
    mockTemplates.set('p_carth', utc(3, 3000).getExportBuffer());
    PartyManager.XPPool = 5000;
    PartyManager.AddAvailableNPCByTemplate(2, 'p_carth');
    expect([templateValue(2, 'Experience'), templateValue(2, 'JoiningXP')]).toEqual([3000, 0]);
    const carth = creature(3000, 0);
    PartyManager.ApplySpawnCatchUp(carth, 2);
    expect(carth.experience).toBe(5000);
  });

  test('K1: one recruited where they stand holds the joining experience too', () => {
    start(KOTOR);
    PartyManager.XPPool = 1000;
    const carth = creature();
    PartyManager.AddAvailableNPCByObject(2, carth);
    expect([carth.experience, carth.joiningXP]).toEqual([0, 2000]);
  });

  test('TSL pays at once and has no joining experience', () => {
    start(TSL);
    PartyManager.XPPool = 1000;
    PartyManager.AddAvailableNPCByTemplate(2, 'p_carth');
    expect([templateValue(2, 'Experience'), templateValue(2, 'JoiningXP')]).toEqual([2000, 0]);
    const atton = creature();
    PartyManager.AddAvailableNPCByObject(3, atton);
    expect([atton.experience, atton.joiningXP]).toEqual([2000, 0]);
  });
});

describe('party table', () => {
  test('TSL keeps its extra values in the last entry of two lists', async () => {
    const summary = start(TSL);
    Object.assign(PartyManager, { DisableMap: true, DisableHealthRegen: true, ForfeitConditions: 6, LastForfeitViolation: 2 });
    summary.state.update(StatusUpdate.CREDITS, 50);
    summary.state.update(StatusUpdate.CREDITS, -80);
    summary.state.update(StatusUpdate.INFLUENCE_GAINED, 3);
    summary.state.update(StatusUpdate.DARK_SIDE, -4);
    const flags = summary.state.flags;

    const gff = await exported();
    for(const label of ['PT_DISABLEMAP', 'PT_DISABLEREGEN', 'FORFEITCONDS', 'FORFEITVIOL']){
      expect(gff.RootNode.hasField(label)).toBe(false);
    }
    const costs = entries(gff, 'PT_COST_MULT_LIST');
    expect(costs[0].fields).toHaveLength(1);
    expect(costs[2].fields.map((f) => f.label)).toEqual(expect.arrayContaining([
      'PT_DISABLEMAP', 'PT_DISABLEREGEN', 'DISPLAYSPENDING', 'ITEMRECEIVED', 'ITEMLOST', 'JOURNAL', 'LIGHTSHIFT',
      'DARKSHIFT', 'CREDITS', 'CREDITSNET', 'XP', 'STEALTHXP', 'SOUNDPENDING', 'LEVELUPSOUND', 'NEWQUESTSOUND',
      'COMPLETESOUND', 'DARKALIGNSOUND', 'LIGHTALIGNSOUND', 'SUPPRESSED', 'INFGAIN', 'INFLOST', 'MAXFPGAIN', 'MAXFPLOST',
    ]));
    expect(costs[2].fields).toHaveLength(24);

    const loaded = start(TSL);
    await PartyManager.Load(gff);
    expect([PartyManager.DisableMap, PartyManager.DisableHealthRegen]).toEqual([true, true]);
    expect([PartyManager.ForfeitConditions, PartyManager.LastForfeitViolation]).toEqual([6, 2]);
    expect(loaded.state).toMatchObject({ flags, credits: -30, influenceGained: 8, darkShift: 4, xp: 0 });
    expect((GameState.SWRuleSet as any).baseItems.map((b: any) => b.costMultiplier)).toEqual([1, 0.5, 1]);
  });

  test('K1 has none of them', async () => {
    const summary = start(KOTOR);
    summary.state.update(StatusUpdate.XP, 50);
    const gff = await exported();
    expect(entries(gff, 'PT_COST_MULT_LIST')[2].fields).toHaveLength(1);
    expect(entries(gff, 'PT_PAZSIDELIST')[9].fields).toHaveLength(1);
    expect(gff.RootNode.hasField('PT_DISABLEMAP')).toBe(false);
  });

  test('an older TSL save with the values at the top still loads', async () => {
    start(TSL);
    const gff = await exported();
    const strip = (struct: GFFStruct) => { struct.fields = struct.fields.slice(0, 1); };
    strip(entries(gff, 'PT_COST_MULT_LIST')[2]);
    strip(entries(gff, 'PT_PAZSIDELIST')[9]);
    for(const [label, value] of [['PT_DISABLEMAP', 1], ['PT_DISABLEREGEN', 0], ['FORFEITCONDS', 5], ['FORFEITVIOL', 1]] as const){
      gff.RootNode.addField(new GFFField(GFFDataType.INT, label)).setValue(value);
    }
    // It cleared the selection of the companion it removed.
    entries(gff, 'PT_AVAIL_NPCS')[8].getFieldByLabel('PT_NPC_SELECT').setValue(0);
    start(TSL);
    await PartyManager.Load(gff);
    expect([PartyManager.DisableMap, PartyManager.DisableHealthRegen]).toEqual([true, false]);
    expect([PartyManager.ForfeitConditions, PartyManager.LastForfeitViolation]).toEqual([5, 1]);
    expect(PartyManager.NPCS[8].canSelect).toBe(true);
  });

  test('a new TSL save keeps the selection of a companion who is away', async () => {
    start(TSL);
    PartyManager.NPCS[8].canSelect = false;
    const gff = await exported();
    start(TSL);
    await PartyManager.Load(gff);
    expect(PartyManager.NPCS[8].canSelect).toBeFalsy();
  });

  test.each([['K1', KOTOR], ['TSL', TSL]] as const)('%s reads as many members as the table counts, the time played, and planets only for a full map', async (_n, game) => {
    start(game);
    const gff = await exported();
    const root = gff.RootNode;
    const members = root.getFieldByLabel('PT_MEMBERS');
    for(const id of [2, 3]){
      const member = new GFFStruct();
      member.addField(new GFFField(GFFDataType.BYTE, 'PT_IS_LEADER')).setValue(0);
      member.addField(new GFFField(GFFDataType.INT, 'PT_MEMBER_ID')).setValue(id);
      members.addChildStruct(member);
    }
    root.getFieldByLabel('PT_NUM_MEMBERS').setValue(1);
    const map = root.getFieldByLabel('GlxyMap').getChildStructs()[0];
    map.getFieldByLabel('GlxyMapPlntMsk').setValue(2);
    GameState.time = 90;
    PartyManager.SetPlayedSeconds(90);
    await PartyManager.Load(gff);
    expect(PartyManager.CurrentMembers).toEqual([{ isLeader: false, memberID: 2 }]);
    expect([GameState.time, PartyManager.GetPlayedSeconds()]).toEqual([0, 0]);
    expect(Planetary.planets[1].enabled).toBe(true);

    Planetary.planets[1].enabled = false;
    map.getFieldByLabel('GlxyMapNumPnts').setValue(8);
    root.removeFieldByLabel('PT_PLAYEDSECONDS');
    root.addField(new GFFField(GFFDataType.DWORD, 'PT_PLAYEDMINUTES')).setValue(3);
    await PartyManager.Load(gff);
    expect([GameState.time, PartyManager.GetPlayedSeconds()]).toEqual([180, 180]);
    expect(Planetary.planets[1].enabled).toBe(false);
  });

  test('the time played is real time, rounded, and carries on from what the save holds', async () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    start(TSL);
    PartyManager.SetPlayedSeconds(100);
    clock.mockReturnValue(1_000_000 + 60_600);
    const gff = await exported();
    expect(gff.RootNode.getFieldByLabel('PT_PLAYEDSECONDS').getValue()).toBe(161);
    clock.mockReturnValue(5_000_000);
    await PartyManager.Load(gff);
    clock.mockReturnValue(5_010_000);
    expect(PartyManager.GetPlayedSeconds()).toBe(171);
    clock.mockReturnValue(0);
    expect(PartyManager.GetPlayedSeconds()).toBe(0);
    clock.mockRestore();
  });

  test("a TSL save keeps the party's puppets", async () => {
    jest.spyOn(PartyManager, 'ExportPuppetTemplate').mockResolvedValue(undefined);
    start(TSL);
    PartyManager.CurrentPuppets = [];
    PartyManager.Puppets[0] = { available: false, select: true };
    const side: any = { id: 0, addMember: jest.fn() };
    PartyManager.Player = { faction: side } as any;
    const remote = creature();
    PartyManager.AddAvailablePUPByObject(0, remote);
    expect([remote.faction, remote.walkRate]).toEqual([side, 6]);
    PartyManager.Player = undefined as any;
    expect(PartyManager.AddPartyPuppet(0, creature())).toBe(true);
    expect(PartyManager.AddPartyPuppet(0, creature())).toBe(false);
    const gff = await exported();
    expect(entries(gff, 'PT_PUPPETS').map((s: any) => s.getFieldByLabel('PT_PUPPET_ID').getValue())).toEqual([0]);

    start(TSL);
    PartyManager.CurrentPuppets = [];
    PartyManager.Puppets[0] = { available: false, select: true };
    await PartyManager.Load(gff);
    expect(PartyManager.CurrentPuppets).toEqual([{ puppetID: 0 }]);
    expect(PartyManager.Puppets[0].available).toBe(true);
  });

  test.each([['K1', KOTOR, 18], ['TSL', TSL, 23]] as const)('%s ends the Pazaak cards with the cheats-used flag', async (_n, game, cards) => {
    start(game);
    PartyManager.CheatUsed = true;
    PazaakManager.Cards.set(cards - 1, { card: cards - 1, count: 7 });
    const gff = await exported();
    const list = entries(gff, 'PT_PAZAAKCARDS');
    expect(list).toHaveLength(cards + 1);
    const last = list[cards].getFieldByLabel('PT_PAZAAKCOUNT');
    expect([last.getType(), last.getValue()]).toEqual([GFFDataType.BYTE, 1]);
    expect(list[cards - 1].getFieldByLabel('PT_PAZAAKCOUNT').getType()).toBe(GFFDataType.INT);

    start(game);
    await PartyManager.Load(gff);
    expect(PazaakManager.Cards.get(cards - 1)!.count).toBe(7);
    expect(PazaakManager.Cards.get(cards)?.count ?? 0).toBe(0);
  });
});
