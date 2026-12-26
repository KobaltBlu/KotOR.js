/**
 * Party experience: plot and script XP raise the XP status icon, kill
 * experience (plotNotice false) does not.
 * @jest-environment node
 */
import { describe, expect, test, beforeEach, jest } from '@jest/globals';

const enableIcon = jest.fn();
jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    GameKey: 'KOTOR',
    GameObjectManager: { GetNextPlayerId: () => 0x7fffffff },
    SWRuleSet: { creatureAppearances: [] as any[], spells: [] as any[], expTable: { expList: [] as any[] } },
    TwoDAManager: { datatables: new Map() },
    GlobalVariableManager: { SetGlobalNumber: jest.fn() },
    UINotificationManager: { EnableUINotificationIconType: (...a: unknown[]) => enableIcon(...a) },
    iniConfig: undefined as any,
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
import { setMultiplayerRole } from '@engine/multiplayer/multiplayerRole';

function member(npcId: number){
  const c: any = {
    npcId,
    experience: 0,
    tag: npcId < 0 ? '' : 'carth',
    getTag(){ return this.tag; },
    getHasFeat: () => false,
    getTotalClassLevel: () => 1,
    getEffectiveLevel: () => 1,
    canLevelUp: () => false,
    addXP(v: number){ this.experience += v; enableIcon('addXP'); },
  };
  return c;
}

describe('PartyManager.GiveXP plot notice', () => {
  let pc: any;
  let carth: any;
  beforeEach(() => {
    enableIcon.mockClear();
    pc = member(-1);
    carth = member(2);
    PartyManager.Player = pc;
    PartyManager.party = [pc, carth];
    PartyManager.XPPool = 0;
  });

  test('plot XP raises the XP icon', () => {
    PartyManager.GiveXP(100);
    expect(pc.experience).toBe(100);
    expect(enableIcon).toHaveBeenCalled();
  });

  test('kill XP adds experience without the XP icon', () => {
    PartyManager.GiveXP(100, false);
    expect(pc.experience).toBe(100);
    expect(carth.experience).toBeGreaterThan(0);
    expect(PartyManager.XPPool).toBe(100);
    expect(enableIcon).not.toHaveBeenCalled();
  });

  test('a guest only sees the icon, as the host sends the totals', () => {
    setMultiplayerRole('guest');
    try{
      PartyManager.GiveXP(100);
    }finally{
      setMultiplayerRole('single');
    }
    expect([pc.experience, carth.experience, PartyManager.XPPool]).toEqual([0, 0, 0]);
    expect(enableIcon).toHaveBeenCalledTimes(1);
  });

  test('a companion who joins catches up on the host only', () => {
    PartyManager.XPPool = 1000;
    carth.getXP = () => carth.experience;
    setMultiplayerRole('guest');
    try{
      PartyManager.ApplySpawnCatchUp(carth, 2);
    }finally{
      setMultiplayerRole('single');
    }
    expect(carth.experience).toBe(0);
    PartyManager.ApplySpawnCatchUp(carth, 2);
    expect(carth.experience).toBeGreaterThan(0);
  });
});
