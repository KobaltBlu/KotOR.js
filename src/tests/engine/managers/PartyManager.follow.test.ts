/**
 * Who follows whom: standing orders, changing leader, and the formation.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

const mockRun = jest.fn();
const mockGameState: any = {
  GameKey: "KOTOR",
  NWScript: { Run: (...a: unknown[]) => mockRun(...a) },
  SWRuleSet: { creatureAppearances: [], spells: [], expTable: { expList: [] } },
  ActionFactory: { ActionFollowLeader: class { type = 0x3d; } },
};
jest.mock("@engine/runtime/GameState", () => ({ GameState: mockGameState }));
jest.mock("@engine/module/creature/Creature", () => ({ Creature: class {}, createDefaultPartyFollowInfo: () => ({}) }));
jest.mock("@engine/module/PlayerCharacter", () => ({ PlayerCharacter: class {} }));
jest.mock("@engine/module/guards/isCreature", () => ({ isCreature: () => false }));
jest.mock("@engine/loaders", () => ({ ResourceLoader: {} }));
jest.mock("@core/filesystem/GameFileSystem", () => ({ GameFileSystem: {} }));
jest.mock("@engine/save/CurrentGame", () => ({ CurrentGame: {} }));
jest.mock("@engine/pathfinding/openWalkLocation", () => ({
  // The nearest free spot is one metre to the side.
  findOpenWalkLocation: (_area: any, from: any, out: any) => { out.copy(from); out.x += 1; return true; },
}));
jest.mock("@engine/pathfinding/partyFollowLine", () => ({ followLineClear: () => true }));
jest.mock("@engine/combat/attackRange", () => ({ getPathPersonalSpace: () => 0.5 }));
const mockIsSafe = jest.fn((..._args: any[]) => true);
jest.mock("@engine/pathfinding/safeWalkPoint", () => ({ isSafeWalkPoint: (...a: any[]) => mockIsSafe(...a) }));

import { Vector3 } from "@math";
import { ActionType } from "@core/enums/actions/ActionType";
import { PartyManager } from "@engine/managers/PartyManager";
import { PartyFollowState } from "@engine/pathfinding/partyFollow";
import { partyFollowPath } from "@engine/pathfinding/PartyFollowPath";

function member(id: number): any {
  const queue: any = [];
  queue.add = (a: unknown) => queue.push(a);
  return { id, npcId: id, isPM: true, actionQueue: queue, isDead: () => false, getPortraitResRef: () => "", perceptionList: [], clearVisibleList: jest.fn(),
    position: new Vector3(id, 0, 0), setPosition(p: any){ this.position.copy(p); } };
}

let a: any, b: any, c: any;
beforeEach(() => {
  [a, b, c] = [member(1), member(2), member(3)];
  mockGameState.PartyManager = PartyManager;
  PartyManager.party = [a, b, c];
  PartyManager.CurrentMembers = [];
  PartyManager.formationInvert = false;
  partyFollowPath.reset();
  mockRun.mockClear();
});

describe("the follow order", () => {
  it("is given once to everyone but the leader", () => {
    for(const pm of [a, b, c, b]) PartyManager.QueueFollowLeader(pm);
    expect(a.actionQueue).toHaveLength(0);
    expect(b.actionQueue.map((x: any) => x.type)).toEqual([ActionType.ActionFollowLeader]);
    expect(c.actionQueue).toHaveLength(1);
  });

  it("starts over when a member's orders are cleared, or waits for the trail when it got lost", () => {
    partyFollowPath.members[2].state = PartyFollowState.Offset;
    PartyManager.OnActionsCleared(c);
    expect(partyFollowPath.members[2].state).toBe(PartyFollowState.Reset);
    PartyManager.WaitForPath(c);
    expect(partyFollowPath.members[2].state).toBe(PartyFollowState.WaitingForPath);
    PartyManager.FindFollowPath(c);
    expect(partyFollowPath.members[2].state).toBe(PartyFollowState.FindPath);
    PartyManager.OnActionsCleared(member(9));
    expect(partyFollowPath.members[2].state).toBe(PartyFollowState.FindPath);
  });
});

describe("changing leader", () => {
  it("turns the party like a wheel, starts the trail over at the new leader, and runs the leader script on the new one", () => {
    partyFollowPath.count = 7;
    const foe = { object: member(9), data: 1 };
    a.perceptionList = [foe, { object: c, data: 3 }];
    PartyManager.SwitchLeaderAtIndex(2);
    expect(PartyManager.party.map((pm) => pm.id)).toEqual([3, 1, 2]);
    expect(c.perceptionList).toEqual([foe]);
    expect(a.clearVisibleList).toHaveBeenCalledTimes(1);
    expect(partyFollowPath.count).toBe(1);
    expect(partyFollowPath.newest().x).toBe(3);
    expect(partyFollowPath.members[1].hold).toBe(true);
    expect(partyFollowPath.members[2].hold).toBe(true);
    expect(mockRun).toHaveBeenCalledWith("k_hen_leadchng", c);
  });

  it("lays two points behind the leader and moves whoever stands in a bad spot", () => {
    const area: any = {};
    for(const pm of [a, b, c]) pm.area = area;
    mockIsSafe.mockImplementation((_area, _point, owner) => owner !== b);
    PartyManager.SwitchLeaderAtIndex(2);
    mockIsSafe.mockImplementation(() => true);
    expect(partyFollowPath.count).toBe(3);
    expect([a, b, c].map((pm) => pm.position.x)).toEqual([1, 3, 3]);
  });

  it("gives each member back the target it had when it last led", () => {
    const select = jest.fn();
    mockGameState.CursorManager = { setReticleSelectedObject: select };
    const foe = { id: 50 };
    a.combatData = { lastAttackTarget: foe };
    PartyManager.SwitchLeaderAtIndex(1);
    expect(select).toHaveBeenLastCalledWith(undefined, { lookAt: false });
    PartyManager.SwitchLeaderAtIndex(2);
    expect(PartyManager.party[0]).toBe(a);
    expect(select).toHaveBeenLastCalledWith(foe, { lookAt: false });
    delete mockGameState.CursorManager;
  });
});

describe("the formation", () => {
  it("is mirrored when the party turns round, not swapped", () => {
    const before = PartyManager.getFormationOffsets().map((o) => ({ ...o }));
    PartyManager.invertFormation();
    const after = PartyManager.getFormationOffsets();
    for(const i of [1, 2]){
      expect(after[i].x).toBe(-before[i].x);
      expect(after[i].y).toBe(before[i].y);
    }
  });
});
