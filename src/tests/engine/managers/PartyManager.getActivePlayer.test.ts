/**
 * getActivePlayer / getPCIteratorList — living PC over orphaned Player.
 * @jest-environment node
 */
import { describe, expect, test, beforeEach, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    GameKey: 'KOTOR',
    GameObjectManager: { GetNextPlayerId: () => 0x7fffffff },
    SWRuleSet: { creatureAppearances: [] as any[], spells: [] as any[], expTable: { expList: [] as any[] } },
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
  partyFollowPath: Object.assign(() => {}, { reset: jest.fn(), leaderChanged: jest.fn() }),
}));
jest.mock('@engine/pathfinding/openWalkLocation', () => ({ findOpenWalkLocation: (): null => null }));
jest.mock('@engine/combat/attackRange', () => ({ getPathPersonalSpace: () => 0.5 }));

import { PartyManager } from '@engine/managers/PartyManager';
import { setMultiplayerRole } from '@engine/multiplayer/multiplayerRole';

function makeCreature(opts: {
  id: number;
  isPlayer?: boolean;
  npcId?: number;
  dead?: boolean;
  destroyed?: boolean;
}) {
  return {
    id: opts.id,
    isPlayer: !!opts.isPlayer,
    npcId: opts.npcId ?? (opts.isPlayer ? -1 : 0),
    isPM: true,
    destroyed: !!opts.destroyed,
    isDead: () => !!opts.dead,
    getPortraitResRef: () => '',
    portrait: undefined,
  } as any;
}

describe('PartyManager.getActivePlayer', () => {
  beforeEach(() => {
    PartyManager.party = [];
    PartyManager.Player = undefined as any;
  });

  test('prefers living party[0] PC over orphaned dead Player', () => {
    const living = makeCreature({ id: 647, isPlayer: true });
    const stale = makeCreature({ id: 645, isPlayer: true, dead: true });
    PartyManager.party = [living];
    PartyManager.Player = stale;
    expect(PartyManager.getActivePlayer()).toBe(living);
  });

  test('falls back to living Player in party when leader is CNPC', () => {
    const carth = makeCreature({ id: 224, isPlayer: false, npcId: 2 });
    const pc = makeCreature({ id: 1, isPlayer: true });
    PartyManager.party = [carth, pc];
    PartyManager.Player = pc;
    expect(PartyManager.getActivePlayer()).toBe(pc);
  });

  test('getPCIteratorList returns living party[0] when Player is orphaned/dead', () => {
    const living = makeCreature({ id: 647, isPlayer: true });
    const stale = makeCreature({ id: 645, isPlayer: true, dead: true });
    PartyManager.party = [living];
    PartyManager.Player = stale;
    expect(PartyManager.getPCIteratorList()).toEqual([living]);
  });

  test('syncPlayerToActivePartyPC heals orphaned dead Player to party[0]', () => {
    const living = makeCreature({ id: 647, isPlayer: true });
    const stale = makeCreature({ id: 645, isPlayer: true, dead: true });
    PartyManager.party = [living];
    PartyManager.Player = stale;
    PartyManager.syncPlayerToActivePartyPC();
    expect(PartyManager.Player).toBe(living);
  });

  test('syncPlayerToActivePartyPC no-ops when CNPC is party leader', () => {
    const carth = makeCreature({ id: 224, isPlayer: false, npcId: 2 });
    const pc = makeCreature({ id: 1, isPlayer: true });
    PartyManager.party = [carth, pc];
    PartyManager.Player = pc;
    PartyManager.syncPlayerToActivePartyPC();
    expect(PartyManager.Player).toBe(pc);
  });

  test('a new leader takes over what the old one had noticed', () => {
    const pc = makeCreature({ id: 1, isPlayer: true });
    const carth = makeCreature({ id: 224, isPlayer: false, npcId: 2 });
    const guard = makeCreature({ id: 9 });
    pc.perceptionList = [{ object: carth, data: 3 }, { object: guard, data: 1 }];
    pc.clearVisibleList = jest.fn();
    carth.perceptionList = [{ object: pc, data: 3 }];
    PartyManager.HandOverPerception(pc, carth);
    expect(carth.perceptionList).toEqual([{ object: guard, data: 1 }]);
    expect(pc.clearVisibleList).toHaveBeenCalledTimes(1);
  });

  test('MakePlayerLeader rebinds orphaned Player then promotes PC over CNPC', () => {
    const carth = makeCreature({ id: 224, isPlayer: false, npcId: 2 });
    carth.position = { x: 10, y: 20, z: 0, clone() { return { ...this }; } };
    carth.clearVisibleList = jest.fn();
    carth.setPosition = jest.fn((p: any) => { Object.assign(carth.position, p); });
    const pc = makeCreature({ id: 647, isPlayer: true });
    pc.position = { x: 100, y: 200, z: 0, clone() { return { ...this }; } };
    pc.setPosition = jest.fn((p: any) => { Object.assign(pc.position, p); });
    const stale = makeCreature({ id: 645, isPlayer: true, dead: true });
    stale.position = { x: 0, y: 0, z: 0, clone() { return { ...this }; } };

    PartyManager.party = [carth, pc];
    PartyManager.Player = stale; // not in party
    PartyManager.CurrentMembers = [
      { isLeader: true, memberID: 2 },
    ];
    PartyManager.MakePlayerLeader(true);

    expect(PartyManager.Player).toBe(pc);
    expect(PartyManager.party[0]).toBe(pc);
    expect(PartyManager.party[1]).toBe(carth);
    expect(pc.setPosition).toHaveBeenCalled();
    expect(carth.setPosition).toHaveBeenCalled();
  });
});

/**
 * k_ptar_alertzelk InitConversation gate:
 * JumpToObject runs only when GetFirstPC() != GetPartyMemberByIndex(0).
 */
describe('PartyManager alertzelk GetFirstPC vs party[0] gate', () => {
  beforeEach(() => {
    PartyManager.party = [];
    PartyManager.Player = undefined as any;
  });

  test('PC party leader: GetFirstPC === party[0] (no JumpToObject branch)', () => {
    const pc = makeCreature({ id: 1, isPlayer: true, npcId: -1 });
    const carth = makeCreature({ id: 2, isPlayer: false, npcId: 2 });
    PartyManager.party = [pc, carth];
    PartyManager.Player = pc;
    expect(PartyManager.getFirstPC()).toBe(pc);
    expect(PartyManager.getFirstPC()).toBe(PartyManager.party[0]);
  });

  test('Carth party leader: GetFirstPC !== party[0] (JumpToObject branch)', () => {
    const carth = makeCreature({ id: 2, isPlayer: false, npcId: 2 });
    const pc = makeCreature({ id: 1, isPlayer: true, npcId: -1 });
    PartyManager.party = [carth, pc];
    PartyManager.Player = pc;
    expect(PartyManager.party[0]).toBe(carth);
    expect(PartyManager.getFirstPC()).toBe(pc);
    expect(PartyManager.getFirstPC()).not.toBe(PartyManager.party[0]);
  });
});

describe('the player list', () => {
  const host = makeCreature({ id: 1, isPlayer: true });
  const companion = makeCreature({ id: 2, npcId: 3 });
  const guest = makeCreature({ id: 7, npcId: 1000 });
  const everyone = () => {
    const list = [];
    for(let pc = PartyManager.getFirstPC(); pc; pc = PartyManager.getNextPC()) list.push(pc.id);
    return list;
  };

  beforeEach(() => {
    PartyManager.party = [host, companion, guest];
    PartyManager.Player = host;
  });

  test('has the host first and then each guest, but no companions, in a hosted game', () => {
    setMultiplayerRole('host');
    expect(everyone()).toEqual([1, 7]);
    setMultiplayerRole('single');
  });

  test('has one player in any other game', () => {
    expect(everyone()).toEqual([1]);
  });
});
