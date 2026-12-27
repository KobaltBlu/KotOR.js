/**
 * A character switched in with SwitchPlayerCharacter stays the player when the
 * party moves to another module (TSL prologue: T3-M4 takes the lift to
 * 002EBO) — the player's own character is not spawned beside it.
 * @jest-environment node
 */
import { describe, expect, test, jest } from '@jest/globals';

jest.mock('@engine/module/creature/Creature', () => ({ Creature: class {} }));
jest.mock('@engine/module/PlayerCharacter', () => ({
  PlayerCharacter: jest.fn(() => { throw new Error('player character spawned'); }),
}));
jest.mock('@engine/runtime/EngineLocation', () => ({ __esModule: true, default: class {} }));
jest.mock('@engine/module/area/AreaLoadContext', () => ({ getDefaultAreaLoadContext: (): undefined => undefined }));
jest.mock('@core/resource/GFFObject', () => ({ GFFObject: class {} }));

import { AreaPartyBootstrap } from '@engine/module/area/AreaPartyBootstrap';
import { PlayerCharacter } from '@engine/module/PlayerCharacter';
import { Creature } from '@engine/module/creature/Creature';

function makeContext(switchedNPC: number){
  const partyManager: any = {
    Player: undefined,
    SwitchedPlayerNPC: switchedNPC,
    CurrentMembers: [{ isLeader: true, memberID: 8 }],
    IsAvailable: () => true,
    party: [] as any[],
    QueueFollowLeader: () => {},
  };
  const context: any = {
    getPartyManager: () => partyManager,
    getSceneGroups: () => ({ party: { add: () => {} } }),
    isLoadingSave: () => false,
  };
  return { partyManager, context };
}

const area: any = { miniGame: false, getPlayerTemplate: () => ({}) };

describe('AreaPartyBootstrap switched player', () => {
  test('does not spawn the player character while switched', async () => {
    const { context } = makeContext(8);
    await AreaPartyBootstrap.loadPlayer(area, context);
    expect(PlayerCharacter).not.toHaveBeenCalled();
  });

  test('the switched-in member leads the party as the player', () => {
    const { partyManager, context } = makeContext(8);
    const kreia = { npcId: 7 };
    const t3 = { npcId: 8, isPC: 0 };
    partyManager.party = [kreia, undefined, t3];

    AreaPartyBootstrap.restoreSwitchedPlayer(area, context);

    expect(partyManager.Player).toBe(t3);
    expect(t3.isPC).toBe(1);
    expect(partyManager.party).toEqual([t3, kreia]);
  });

  test('no switch leaves the party as it was', () => {
    const { partyManager, context } = makeContext(-1);
    const t3 = { npcId: 8 };
    partyManager.party = [t3];
    AreaPartyBootstrap.restoreSwitchedPlayer(area, context);
    expect(partyManager.Player).toBeUndefined();
    expect(partyManager.party).toEqual([t3]);
  });

  test('a companion who left while nobody was spawned leaves no empty slot', async () => {
    const { partyManager, context } = makeContext(-1);
    const player = { npcId: -1 };
    let leader: unknown;
    partyManager.CurrentMembers = [];
    partyManager.Player = player;
    partyManager.party = [undefined, player];
    partyManager.resetFollowPath = (pm: unknown) => { leader = pm; };
    const plainArea: any = { ...area, assignArea: () => {}, resolveCombatRoundObjectReferences: () => {} };
    (player as any).getCurrentRoom = () => {};
    await AreaPartyBootstrap.loadParty(plainArea, context);
    expect(partyManager.party).toEqual([player]);
    expect(leader).toBe(player);
  });

  test('a switched-in player keeps its NPC id across a module load', async () => {
    const { partyManager, context } = makeContext(8);
    const t3: any = Object.assign(new (Creature as any)(), {
      npcId: 8,
      collisionManager: {},
      clearAllActions: () => {},
      load: () => {},
      loadModel: async () => ({}),
      getCurrentRoom: () => {},
      setFacing: () => {},
      position: { copy: () => {} },
      container: {},
    });
    partyManager.Player = t3;
    partyManager.GetCreatureStartingPartyIndex = () => 0;
    partyManager.GetSpawnLocation = () => ({ position: {}, rotation: { x: 0, y: 1 } });
    const switchedArea: any = { ...area, assignArea: () => {} };
    await AreaPartyBootstrap.loadPlayer(switchedArea, context);
    expect(t3.npcId).toBe(8);
  });
});
