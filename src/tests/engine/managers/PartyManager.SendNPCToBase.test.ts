/**
 * TSL: sending a companion back to base stores them and takes their creature
 * out of the area. They must not be left standing where the party was.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const objects = new Map<number, any>();

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    GameKey: 'TSL',
    SOLOMODE: false,
    module: undefined as any,
    group: { creatures: { add: () => {} } },
    GameObjectManager: {
      GetObjectById: (id: number) => objects.get(id),
      RemoveObject: (o: any) => { objects.delete(o.id); },
    },
  },
}));
jest.mock('@engine/module/creature/Creature', () => ({ Creature: class {}, createDefaultPartyFollowInfo: () => ({}) }));
jest.mock('@engine/module/PlayerCharacter', () => ({ PlayerCharacter: class {} }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: (o: any) => !!o?.creature }));
jest.mock('@engine/loaders', () => ({ ResourceLoader: {} }));
jest.mock('@core/filesystem/GameFileSystem', () => ({ GameFileSystem: {} }));
jest.mock('@engine/save/CurrentGame', () => ({ CurrentGame: {} }));
jest.mock('@engine/pathfinding/PartyFollowPath', () => ({ partyFollowPath: () => {} }));
jest.mock('@engine/pathfinding/openWalkLocation', () => ({ findOpenWalkLocation: (): null => null }));
jest.mock('@engine/combat/attackRange', () => ({ getPathPersonalSpace: () => 0.5 }));

import { GFFObject } from '@core/resource/GFFObject';
import { PartyManager } from '@engine/managers/PartyManager';
import { GameState } from '@engine/runtime/GameState';

let nextId = 1;
function creature(npcId: number, over: any = {}): any {
  const c: any = {
    creature: true, id: nextId++, npcId, assignedPuppetId: -1,
    container: { removeFromParent: jest.fn() },
    clearAllEffects: jest.fn(),
    save: jest.fn(() => new GFFObject()),
    setNoFadeOnDestroy: jest.fn(), setFadeOutTime: jest.fn(),
    setDelayUntilFade: jest.fn(), setDelayUntilDestroy: jest.fn(),
    setWillDestroy: jest.fn((v: boolean) => { c.willDestroy = v; }),
    onServerDestroyEvent: jest.fn(),
    ...over,
  };
  objects.set(c.id, c);
  return c;
}

describe('PartyManager.SendNPCToBase', () => {
  let player: any;
  let area: any;

  beforeEach(() => {
    objects.clear();
    jest.spyOn(PartyManager, 'RebuildPortraitOrder').mockImplementation(() => undefined as any);
    jest.spyOn(PartyManager, 'ExportPartyMemberTemplate').mockResolvedValue(undefined as any);
    jest.spyOn(PartyManager, 'ExportPuppetTemplate').mockResolvedValue(undefined as any);
    area = { creatures: [] as any[], attachObject: (c: any) => { area.creatures.push(c); } };
    (GameState as any).module = { area, aiScheduler: { setAILevel: () => {} } };
    (GameState as any).SOLOMODE = false;
    player = creature(-1);
    PartyManager.Player = player;
    PartyManager.party = [player];
    PartyManager.CurrentMembers = [];
    PartyManager.CurrentPuppets = [];
    for(const id of [0, 1]) PartyManager.NPCS[id] = { available: true, canSelect: true, spawned: false } as any;
  });

  function join(c: any){
    PartyManager.party.push(c);
    PartyManager.CurrentMembers.push({ isLeader: false, memberID: c.npcId } as any);
    PartyManager.NPCS[c.npcId].gameObject = c;
    return c;
  }

  it('stores a party member, then removes them from the party and the area', () => {
    const atton = join(creature(0));
    (GameState as any).SOLOMODE = true;

    expect(PartyManager.SendNPCToBase(0)).toBe(true);

    expect(atton.clearAllEffects).toHaveBeenCalled();
    expect(atton.save).toHaveBeenCalled();
    expect(atton.willDestroy).toBe(true);
    expect(objects.has(atton.id)).toBe(false);
    expect(PartyManager.party).toEqual([player]);
    expect(PartyManager.CurrentMembers).toEqual([]);
    expect(PartyManager.NPCS[0].gameObject).toBeUndefined();
    expect(PartyManager.IsAvailable(0)).toBeTruthy();
    expect((GameState as any).SOLOMODE).toBe(false);
  });

  it('leaves no body or loot when the companion was knocked out', () => {
    const atton = join(creature(0, { isDead: () => true }));
    PartyManager.SendNPCToBase(0);
    expect(atton.onServerDestroyEvent).not.toHaveBeenCalled();
    expect(atton.serverDestroyed).toBe(true);
  });

  it('removes a companion who is only standing in the area', () => {
    join(creature(0));
    const baoDur = creature(1);
    PartyManager.NPCS[1].gameObject = baoDur;

    expect(PartyManager.SendNPCToBase(1)).toBe(true);
    expect(baoDur.willDestroy).toBe(true);
    expect(PartyManager.party).toHaveLength(2);
  });

  it('reports false when that companion has no creature', () => {
    expect(PartyManager.SendNPCToBase(1)).toBe(false);
  });

  it("takes the companion's puppet along", () => {
    join(creature(1, { assignedPuppetId: 0 }));
    const remote = creature(-1);
    PartyManager.Puppets[0] = { available: true, gameObject: remote } as any;
    PartyManager.CurrentPuppets = [{ puppetID: 0 }] as any;

    PartyManager.SendNPCToBase(1);

    expect(remote.willDestroy).toBe(true);
    expect(PartyManager.CurrentPuppets).toEqual([]);
  });
});
