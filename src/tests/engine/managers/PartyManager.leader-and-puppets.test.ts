/**
 * Who leads the party, who GetNextPC lists, and the puppet a companion brings
 * along (Bao-Dur's remote), as both games have it.
 * @jest-environment node
 */
import { beforeEach, afterEach, describe, expect, jest, test } from '@jest/globals';
import { ActionType } from '@core/enums/actions/ActionType';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/module/PlayerCharacter', () => ({ PlayerCharacter: class {} }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: (o: any) => !!o?.isTestCreature }));
jest.mock('@engine/loaders', () => ({ ResourceLoader: { loadCachedResource: (): undefined => undefined } }));
jest.mock('@core/filesystem/GameFileSystem', () => ({ GameFileSystem: {} }));
jest.mock('@engine/save/CurrentGame', () => ({ CurrentGame: {} }));
jest.mock('@engine/pathfinding/PartyFollowPath', () => ({
  partyFollowPath: { reset: jest.fn(), resetMember: jest.fn(), leaderChanged: jest.fn(), getFollowGoal: () => false },
}));
// The nearest free spot is one metre to the side.
jest.mock('@engine/pathfinding/openWalkLocation', () => ({
  findOpenWalkLocation: (_area: any, wanted: any, out: any) => { out.set(wanted.x + 1, wanted.y, 0); return true; },
}));
jest.mock('@engine/pathfinding/walkLineClear', () => ({
  ...(jest.requireActual('@engine/pathfinding/walkLineClear') as object),
  getRoomAtPoint: () => ({}),
}));
jest.mock('@engine/pathfinding/safeWalkPoint', () => ({ isSafeWalkPoint: () => true }));
jest.mock('@engine/combat/attackRange', () => ({ getPathPersonalSpace: () => 0.5 }));
jest.mock('@engine/module/area/AreaLoadContext', () => ({ getDefaultAreaLoadContext: (): undefined => undefined }));

/** A creature that reads and writes a real template, and knows if it stands in the module. */
jest.mock('@engine/module/creature/Creature', () => {
  const { GFFObject } = require('@core/resource/GFFObject');
  const { GFFField } = require('@core/resource/GFFField');
  const { GFFDataType } = require('@core/enums/resource/GFFDataType');
  const { Vector3 } = require('@math');
  const objects = new Map<number, any>();
  let nextId = 100;
  class Creature {
    static objects = objects;
    isTestCreature = true;
    id = 0; tag = ''; hp = 10; npcId = -1; assignedPuppetId = -1; isPuppet = false;
    position = new Vector3(); rotation = { z: 0 }; container = { children: [] as any[], updateWorldMatrix(){}, removeFromParent(){} }; effects: any[] = []; actionQueue: any = Object.assign([] as any[], { add(this: any[], action: any){ this.push(action); } });
    experience = 0; joiningXP = 0; facing = 0; activity = 0; stealthMode = false;
    area: any; room: any = {}; model: any; aiLevel = 0; serverDestroyed = false; willDestroy = false; destroyed = false;
    constructor(public template: any){}
    load(){
      const read = (label: string, otherwise: any) =>
        this.template.RootNode.hasField(label) ? this.template.RootNode.getFieldByLabel(label).getValue() : otherwise;
      this.tag = read('Tag', '');
      this.hp = read('CurrentHitPoints', 10);
      this.assignedPuppetId = read('AssignedPup', -1);
      this.position.set(read('XPosition', 0), read('YPosition', 0), 0);
      this.id = nextId++;
      objects.set(this.id, this);
    }
    save(){
      const gff = new GFFObject();
      gff.FileType = 'UTC ';
      const add = (type: number, label: string, value: any) =>
        gff.RootNode.addField(new GFFField(type, label)).setValue(value);
      add(GFFDataType.CEXOSTRING, 'Tag', this.tag);
      add(GFFDataType.SHORT, 'CurrentHitPoints', this.hp);
      add(GFFDataType.INT, 'AssignedPup', this.assignedPuppetId);
      add(GFFDataType.FLOAT, 'XPosition', this.position.x);
      add(GFFDataType.FLOAT, 'YPosition', this.position.y);
      return this.template = gff;
    }
    loadModel(){ return Promise.resolve(this.model = { userData: {} }); }
    getHP(){ return this.hp; }
    addEffect(effect: any){ if(effect.revives) this.hp = 1; }
    getTag(){ return this.tag; }
    getXP(){ return 0; }
    addXP(){}
    canLevelUp(){ return false; }
    getLocation(){ return { position: this.position.clone(), area: this.area, getFacing: () => this.facing }; }
    setPosition(p: any){ this.position.copy(p); }
    setFacing(f: number){ this.facing = f; }
    getFacing(){ return this.facing; }
    getPortraitResRef(){ return this.tag; }
    getCurrentRoom(){}
    onSpawn(){}
    perceptionList: any[] = []; clearVisibleList(){} handleAlignmentInfluence(){}
    clearAllActions(){}
    clearAllEffects(){ this.effects = []; }
    setActivity(bits: number, on: boolean){ this.activity = on ? this.activity | bits : this.activity & ~bits; }
    setStealthMode(on: boolean){ this.stealthMode = on; }
    setWillDestroy(v: boolean){ this.willDestroy = v; }
    setNoFadeOnDestroy(){} setFadeOutTime(){} setDelayUntilFade(){} setDelayUntilDestroy(){}
    destroy(){ this.destroyed = true; objects.delete(this.id); }
  }
  return { Creature, createDefaultPartyFollowInfo: () => ({}) };
});

import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine';
import { Vector3 } from '@math';
import { AILevel } from '@core/enums/module/AILevel';
import { PartyManager } from '@engine/managers/PartyManager';
import { AreaPartyBootstrap } from '@engine/module/area/AreaPartyBootstrap';
import { AreaGITSerializer } from '@engine/module/serialization/AreaGITSerializer';
import { Creature } from '@engine/module/creature/Creature';
import { StatusSummaryState } from '@engine/rules/StatusSummary';
import { GFFObject } from '@core/resource/GFFObject';
import { GFFField } from '@core/resource/GFFField';
import { GFFDataType } from '@core/enums/resource/GFFDataType';

const { KOTOR, TSL } = GameEngineType;
const objects: Map<number, any> = (Creature as any).objects;
const BAODUR = 1;
const REMOTE = 0;

function newArea(): any {
  return {
    creatures: [] as any[],
    attachObject(o: any){ o.area = this; if(!this.creatures.includes(o)) this.creatures.push(o); },
    assignArea(o: any){ o.area = this; },
  };
}

function start(game: GameEngineType){
  objects.clear();
  const area = newArea();
  Object.assign(GameState as any, {
    GameKey: game, PartyManager, SOLOMODE: false, time: 0,
    module: { area, aiScheduler: { setAILevel: (o: any, level: number) => { o.aiLevel = level; } } },
    group: { creatures: { add(){} }, party: { add(){} } },
    GameObjectManager: {
      GetObjectById: (id: number) => objects.get(id),
      RemoveObject: (o: any) => objects.delete(o.id),
    },
    ActionFactory: { ActionFollowLeader: class { type = ActionType.ActionFollowLeader; } },
    GameEffectFactory: { EffectResurrection: class { revives = true; setDurationType(){} } },
    StatusSummaryManager: { state: new StatusSummaryState() },
    TwoDAManager: { datatables: new Map() },
  });
  for(let i = 0; i < 12; i++) (PartyManager.NPCS as any)[i] = { available: false, canSelect: true, spawned: false };
  for(let i = 0; i < 3; i++) PartyManager.Puppets[i] = { available: false, select: true };
  Object.assign(PartyManager, {
    party: [], CurrentMembers: [], CurrentPuppets: [], PuppetCount: 0, PortraitOrder: [], SwitchedPlayerNPC: -1,
  });
  const player = character('player');
  player.isPlayer = true;
  PartyManager.Player = player;
  PartyManager.party = [player];
  return { area, player };
}

function character(tag: string, x = 0): any {
  const gff = new GFFObject();
  gff.FileType = 'UTC ';
  gff.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, 'Tag')).setValue(tag);
  gff.RootNode.addField(new GFFField(GFFDataType.FLOAT, 'XPosition')).setValue(x);
  const creature = new Creature(gff) as any;
  creature.load();
  GameState.module.area.attachObject(creature);
  return creature;
}

/** A companion standing in the area who joins through AddPartyMember. */
function join(npcId: number, tag: string): any {
  const companion = character(tag);
  PartyManager.NPCS[npcId].available = true;
  PartyManager.AddCreatureToParty(npcId, companion);
  return companion;
}

/** What the Telos script does with Bao-Dur and his remote, in its order. */
function recruitBaoDur(){
  const placed = character('baodur', 40);
  const placedRemote = character('remote', 42);
  PartyManager.NPCS[BAODUR].available = true;
  PartyManager.NPCS[BAODUR].template = placed.save();
  PartyManager.AddAvailablePUPByObject(REMOTE, placedRemote);
  PartyManager.AddCreatureToParty(BAODUR, placed);
  expect(PartyManager.AssignPUP(REMOTE, BAODUR)).toBe(true);
  PartyManager.RemoveNPCById(BAODUR, true);
  placed.destroy();
  placedRemote.destroy();
  const where: any = { position: placed.position.clone().setX(20), area: GameState.module.area, getFacing: () => 2 };
  const baodur = PartyManager.SpawnNPC(BAODUR, where) as any;
  PartyManager.AddCreatureToParty(BAODUR, baodur);
  return { baodur, remote: PartyManager.GetLivePuppetObject(REMOTE) as any, placedRemote };
}

const tags = () => PartyManager.party.map((pm: any) => pm.tag);
const lead = (tag: string) => PartyManager.SwitchLeaderAtIndex(tags().indexOf(tag));
const context = (loadingSave: boolean): any => ({
  getPartyManager: () => PartyManager,
  getSceneGroups: () => GameState.group,
  isLoadingSave: () => loadingSave,
});
/** The party walks into another area: the old one and all in it are gone. */
async function enterNewArea(loadingSave = false){
  PartyManager.Save();
  for(const o of GameState.module.area.creatures) o.destroy();
  const area = newArea();
  (GameState.module as any).area = area;
  await AreaPartyBootstrap.settleArrival(area, context(loadingSave));
  return area;
}

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(PartyManager, 'ExportPartyMemberTemplate').mockResolvedValue(undefined);
  jest.spyOn(PartyManager, 'ExportPuppetTemplate').mockResolvedValue(undefined);
});
afterEach(() => jest.restoreAllMocks());

describe.each([['KotOR', KOTOR], ['TSL', TSL]] as const)('%s party leader', (_name, game) => {
  test('the order turns until the chosen companion leads', () => {
    start(game);
    join(2, 'carth');
    join(3, 'hk47');
    lead('hk47');
    expect(tags()).toEqual(['hk47', 'player', 'carth']);
    lead('carth');
    expect(tags()).toEqual(['carth', 'hk47', 'player']);
  });

  test('the player takes over when the leading companion leaves', () => {
    start(game);
    join(2, 'carth');
    join(3, 'hk47');
    lead('carth');
    expect(tags()).toEqual(['carth', 'hk47', 'player']);
    expect(PartyManager.RemoveNPCById(2, true)).toBe(true);
    expect(tags()).toEqual(['player', 'hk47']);
  });

  test('the player played as a companion cannot be sent away', () => {
    const { player } = start(game);
    player.npcId = 8;
    PartyManager.SwitchedPlayerNPC = 8;
    expect(PartyManager.RemoveNPCById(8, true)).toBe(false);
    expect(tags()).toEqual(['player']);
  });

  test('entering an area ends stealth and solo mode, loading a save does not', async () => {
    const { player } = start(game);
    const carth = join(2, 'carth');
    const sneak = () => {
      GameState.SOLOMODE = true;
      for(const c of [player, carth]){ c.stealthMode = true; c.activity = 3; }
    };
    sneak();
    await AreaPartyBootstrap.settleArrival(GameState.module.area, context(true));
    expect([GameState.SOLOMODE, player.stealthMode, carth.stealthMode]).toEqual([true, true, true]);
    await AreaPartyBootstrap.settleArrival(GameState.module.area, context(false));
    expect([GameState.SOLOMODE, player.stealthMode, carth.stealthMode]).toEqual([false, false, false]);
    expect([player.activity, carth.activity]).toEqual([2, 2]);
  });
});

describe.each([['KotOR', KOTOR], ['TSL', TSL]] as const)('storing companions in %s', (_name, game) => {
  test('covers one who stands in the area outside the party', () => {
    start(game);
    const where: any = { position: new Vector3(20, 0, 0), area: GameState.module.area, getFacing: () => 0 };
    for(const id of [2, 3]){
      PartyManager.NPCS[id].available = true;
      PartyManager.NPCS[id].template = character('stored' + id).save();
    }
    const bystander = PartyManager.SpawnNPC(2, where) as any;
    bystander.hp = 4;
    const absent = PartyManager.NPCS[3].template;
    PartyManager.Save();
    expect(PartyManager.NPCS[2].template.RootNode.getFieldByLabel('CurrentHitPoints').getValue()).toBe(4);
    expect(PartyManager.NPCS[3].template).toBe(absent);
    expect(PartyManager.CurrentMembers).toEqual([]);
  });
});

test('a companion who spawns again is back on the player\'s side in TSL only', () => {
  for(const [game, side] of [[KOTOR, 'other'], [TSL, 'player']] as const){
    start(game);
    const faction = (name: string): any => ({ id: name, addMember(){}, removeMember(){} });
    (PartyManager.Player as any).faction = faction('player');
    const where: any = { position: new Vector3(20, 0, 0), area: GameState.module.area, getFacing: () => 0 };
    PartyManager.NPCS[2].available = true;
    PartyManager.NPCS[2].template = character('stored').save();
    const companion = PartyManager.SpawnNPC(2, where) as any;
    companion.faction = faction('other');
    PartyManager.SpawnNPC(2, where);
    expect(companion.faction.id).toBe(side);
  }
});

describe('GetFirstPC and GetNextPC', () => {
  const listed = () => {
    const names: string[] = [];
    for(let pc = PartyManager.getFirstPC() as any; pc; pc = PartyManager.getNextPC()) names.push(pc.tag);
    return names;
  };

  test('before any GetFirstPC, KotOR finds nobody and TSL the first companion', () => {
    for(const [game, found] of [[KOTOR, undefined], [TSL, 'carth']] as const){
      start(game);
      join(2, 'carth');
      PartyManager.pcIteratorIndex = -1;
      expect((PartyManager.getNextPC() as any)?.tag).toBe(found);
    }
  });

  test('KotOR only knows the player', () => {
    start(KOTOR);
    join(2, 'carth');
    expect(listed()).toEqual(['player']);
  });

  test('TSL goes on with the companions as they joined, whoever leads', () => {
    start(TSL);
    join(5, 'handmaiden');
    join(2, 'mand');
    lead('mand');
    expect(listed()).toEqual(['player', 'handmaiden', 'mand']);
    PartyManager.Save();
    expect(listed()).toEqual(['player', 'handmaiden', 'mand']);
    expect(PartyManager.CurrentMembers).toEqual([
      { isLeader: false, memberID: 5 }, { isLeader: true, memberID: 2 },
    ]);
  });
});

describe("TSL: Bao-Dur's remote", () => {
  test('comes into the party with him, beside him', () => {
    start(TSL);
    const { baodur, remote, placedRemote } = recruitBaoDur();
    expect(remote).toBeDefined();
    expect(remote).not.toBe(placedRemote);
    expect(remote.tag).toBe('remote');
    expect(remote.position.distanceTo(baodur.position)).toBeLessThan(3);
    expect(remote.facing).toBe(2);
    expect(remote.isPuppet).toBe(true);
    expect(remote.aiLevel).toBe(AILevel.VERY_HIGH);
    expect(PartyManager.CurrentPuppets).toEqual([{ puppetID: REMOTE }]);
    expect(PartyManager.GetPUPOwner(remote)).toBe(baodur);
    expect(GameState.module.area.creatures).toContain(remote);
  });

  test('leaves with him, and comes back as it was', () => {
    start(TSL);
    const { remote } = recruitBaoDur();
    remote.hp = 7;
    PartyManager.RemoveNPCById(BAODUR, true);
    expect(PartyManager.CurrentPuppets).toEqual([]);
    expect(remote.isPuppet).toBe(false);
    expect(remote.serverDestroyed).toBe(true);
    expect(PartyManager.GetLivePuppetObject(REMOTE)).toBeUndefined();

    PartyManager.AddCreatureToParty(BAODUR, PartyManager.NPCS[BAODUR].gameObject!);
    const back = PartyManager.GetLivePuppetObject(REMOTE)!;
    expect(back).not.toBe(remote);
    expect(back.getHP()).toBe(7);
  });

  test('follows him into the next area and is not left in the old one', async () => {
    start(TSL);
    const { baodur, remote } = recruitBaoDur();
    remote.hp = 0;
    const git = AreaGITSerializer.serialize({
      areaOfEffects: [], cameras: [], doors: [], encounters: [], items: [], placeables: [], sounds: [], stores: [],
      triggers: [], waypoints: [], variables: [], weather: {}, areaMap: { exportData: () => new GFFObject().RootNode },
      creatures: [character('czerka'), remote],
      writeNamedVarTable: () => {}, getLocalBoolean: () => false, getLocalNumber: () => 0,
      getAreaPropertiesStruct: () => new GFFObject().RootNode,
    }, { gameKey: 'k2' });
    const kept = git.RootNode.getFieldByLabel('Creature List').getChildStructs();
    expect(kept.map((s: any) => s.getFieldByLabel('Tag').getValue())).toEqual(['czerka']);

    baodur.position.set(80, 0, 0);
    const area = await enterNewArea();
    const next = PartyManager.GetLivePuppetObject(REMOTE)!;
    expect(area.creatures).toEqual([next]);
    expect(next.isPuppet).toBe(true);
    expect(next.position.x).toBe(81);
    expect(next.getHP()).toBe(1);
  });

  test('is stored on the way out, when the old area can no longer be searched', () => {
    start(TSL);
    const { remote } = recruitBaoDur();
    remote.hp = 3;
    objects.clear();
    PartyManager.Save();
    expect(PartyManager.Puppets[REMOTE].template.RootNode.getFieldByLabel('CurrentHitPoints').getValue()).toBe(3);
  });

  test('loading a save puts it where it was', async () => {
    start(TSL);
    const { remote } = recruitBaoDur();
    remote.position.set(33, 4, 0);
    await enterNewArea(true);
    const loaded = PartyManager.GetLivePuppetObject(REMOTE)!;
    expect([loaded.position.x, loaded.position.y]).toEqual([33, 4]);
  });

  test('a save from an older build, with no puppet in the party, gets it back', async () => {
    start(TSL);
    recruitBaoDur();
    PartyManager.CurrentPuppets = [];
    await enterNewArea(true);
    expect(PartyManager.CurrentPuppets).toEqual([{ puppetID: REMOTE }]);
    expect(PartyManager.GetLivePuppetObject(REMOTE)!.isPuppet).toBe(true);
  });

  test('a script that spawns it again moves the one that is there', () => {
    const { area } = start(TSL);
    const { remote } = recruitBaoDur();
    const count = area.creatures.length;
    const where: any = { position: remote.position.clone().setX(60), area, getFacing: () => 1 };
    expect(PartyManager.SpawnAvailablePUP(REMOTE, where)).toBe(remote);
    expect(remote.position.x).toBe(61);
    expect(area.creatures.length).toBe(count);
  });
});
