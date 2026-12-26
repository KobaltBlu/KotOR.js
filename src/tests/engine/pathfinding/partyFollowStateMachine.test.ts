/**
 * How companions follow the leader, played out frame by frame on a flat floor.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";

const mockParty: any[] = [];
const mockMade: any[] = [];

function mockAction(kind: string){
  return class {
    kind = kind;
    params: number[] = [];
    constructor(){ mockMade.push(this); }
    setParameter(i: number, _type: number, value: number){ this.params[i] = value; }
  };
}

const mockObjects = new Map<number, unknown>();
const mockGameState: any = {
  Mode: 1,
  SOLOMODE: false,
  GameKey: "KOTOR",
  PartyManager: {
    FollowState: 0,
    party: mockParty,
    formationInvert: false,
    invertFormation(){ this.formationInvert = !this.formationInvert; },
    getFormationOffsets(){
      const m = this.formationInvert ? -1 : 1;
      return [{ x: 0, y: 0 }, { x: 1.5 * m, y: -0.7 }, { x: -1.5 * m, y: 0.8 }];
    },
  },
  SWRuleSet: { ranges: { 14: { primaryRange: 3 }, 15: { primaryRange: 20 } } },
  GameObjectManager: { GetObjectById: (id: number) => mockObjects.get(id) },
  ActionFactory: {
    ActionMoveToPoint: mockAction("move"),
    ActionCheckMoveToFollowRadius: mockAction("check"),
  },
};

jest.mock("@engine/runtime/GameState", () => ({ GameState: mockGameState }));
jest.mock("@engine/pathfinding/driveStepClear", () => ({
  probeDriveStepClear: (...a: any[]) => mockWorld().solidLine(...(a as [any, any, any, any])),
}));
jest.mock("@engine/pathfinding/creatureCapsuleClear", () => ({
  isCreatureCapsuleClear: (...a: any[]) => mockWorld().creatureLine(mockParty)(...(a as [any, any, any, any])),
}));
jest.mock("@engine/pathfinding/safeWalkPoint", () => ({
  isSafeWalkPoint: (...a: any[]) => mockWorld().safePoint(...(a as [any, any, any])),
}));
jest.mock("@engine/pathfinding/openWalkLocation", () => ({
  findOpenWalkLocation: (...a: any[]) => mockWorld().openSpot(...(a as [any, any, any, any])),
}));
jest.mock("@engine/combat/attackRange", () => ({
  getPathPersonalSpace: () => 0.4,
  getCreaturePersonalSpace: () => 0.4,
}));

function mockWorld(): typeof import("./pathingHarness") {
  return jest.requireActual("./pathingHarness") as typeof import("./pathingHarness");
}

import type { Creature } from "@engine/module/creature/Creature";
import { ActionType } from "@core/enums/actions/ActionType";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import { PartyFollowState } from "@engine/pathfinding/partyFollow";
import { partyFollowPath } from "@engine/pathfinding/PartyFollowPath";
import { followSpeed, getEffectiveFollowRate, stepPartyFollow } from "@engine/pathfinding/partyFollowStateMachine";
import { ensureMovementState } from "@engine/movement/creatureMovementState";
import { DT, makeArea, makeCreature, type TestArea, type Wall } from "./pathingHarness";

let area: TestArea;
let leader: Creature;
let first: Creature;
let second: Creature;

function setup(walls: Wall[] = []){
  area = makeArea(walls);
  leader = makeCreature(area, 1, 0, 0);
  first = makeCreature(area, 2, 1.5, -2);
  second = makeCreature(area, 3, -1.5, -2);
  for(const c of [first, second]) c.actionQueue.push({ type: ActionType.ActionFollowLeader } as any);
  mockParty.push(leader, first, second);
  partyFollowPath.reset(leader.position, 0, area, leader);
}

/** One frame: the leader walks, then each follower with only its follow order left takes its step. */
function frame(dx: number, dy: number, speed: number, each?: () => void){
  if(speed > 0){
    leader.position.x += dx * speed * DT;
    leader.position.y += dy * speed * DT;
    leader.rotation.z = Math.atan2(-dx, dy);
    partyFollowPath.processPoint(leader, area);
  }
  partyFollowPath.update(leader, DT);
  for(const [slot, c] of [[1, first], [2, second]] as [number, Creature][]){
    if((c.actionQueue[0] as any)?.type === ActionType.ActionFollowLeader) stepPartyFollow(c, leader, slot, DT);
  }
  each?.();
}

function walk(dx: number, dy: number, distance: number, speed = 5, each?: () => void){
  const length = Math.hypot(dx, dy);
  for(let gone = 0; gone < distance; gone += speed * DT) frame(dx / length, dy / length, speed, each);
}

function stand(seconds: number, each?: () => void){
  for(let t = 0; t < seconds; t += DT) frame(0, 0, 0, each);
}

const apart = (a: Creature, b: Creature) => Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y);

beforeEach(() => {
  mockParty.length = 0;
  mockMade.length = 0;
  mockObjects.clear();
  mockGameState.PartyManager.FollowState = 0;
  mockGameState.PartyManager.formationInvert = false;
  partyFollowPath.reset();
});

describe("following on open ground", () => {
  it("keeps up with the leader without jumps and ends up beside the trail", () => {
    setup();
    let longest = 0;
    const last = [first.position.clone(), second.position.clone()];
    const watch = () => [first, second].forEach((c, i) => {
      longest = Math.max(longest, c.position.distanceTo(last[i]));
      last[i].copy(c.position);
    });
    walk(0, 1, 40, 5, watch);
    expect(apart(first, leader)).toBeLessThan(5);
    expect(apart(second, leader)).toBeLessThan(6.5);
    stand(4, watch);
    // Two metres back and 1.5 m to the right; four back and 1.5 m to the left.
    expect(first.position.x).toBeCloseTo(1.5, 1);
    expect(second.position.x).toBeCloseTo(-1.5, 1);
    expect(longest).toBeLessThan(0.6);
  });

  it("leaves everyone standing while the leader takes a few steps", () => {
    setup();
    walk(0, 1, 40);
    stand(4);
    const before = [first.position.clone(), second.position.clone()];
    walk(0, 1, 1.5, 2);
    stand(1);
    expect(first.position.distanceTo(before[0])).toBeLessThan(0.01);
    expect(second.position.distanceTo(before[1])).toBeLessThan(0.01);
  });

  it("goes at the leader's own pace, with the walk to match", () => {
    setup();
    walk(0, 1, 30, 1.7);
    expect(first.speed).toBeGreaterThan(1.2);
    expect(first.speed).toBeLessThan(2.4);
    expect(first.setAnimationState).toHaveBeenLastCalledWith(ModuleCreatureAnimState.WALKING);
    walk(0, 1, 30, 5.4);
    expect(first.setAnimationState).toHaveBeenLastCalledWith(ModuleCreatureAnimState.RUNNING);
  });

  it("swaps sides and cuts the way short when the leader comes back past them", () => {
    setup();
    walk(0, 1, 40);
    const invert = jest.spyOn(mockGameState.PartyManager, "invertFormation");
    let furthest = 0;
    walk(0.2, -1, 25, 5, () => { furthest = Math.max(furthest, first.position.y, second.position.y); });
    expect(invert).toHaveBeenCalled();
    invert.mockRestore();
    // They never went up to where the leader turned.
    expect(furthest).toBeLessThan(39.5);
    stand(5);
    expect(apart(first, leader)).toBeLessThan(6);
    expect(apart(second, leader)).toBeLessThan(8);
  });
});

describe("following through narrow places", () => {
  it("goes in the leader's tracks where there's no room at the side", () => {
    // A corridor one metre wide.
    setup([{ minX: 0.5, maxX: 6, minY: 4, maxY: 60 }, { minX: -6, maxX: -0.5, minY: 4, maxY: 60 }]);
    const off: number[] = [];
    walk(0, 1, 40, 5, () => {
      for(const c of [first, second]) if(c.position.y > 5) off.push(Math.abs(c.position.x));
    });
    expect(first.position.y).toBeGreaterThan(30);
    expect(second.position.y).toBeGreaterThan(28);
    expect(Math.max(...off)).toBeLessThanOrEqual(0.1 + 1e-6);
  });

  it("spreads out only after three seconds with room", () => {
    setup();
    walk(0, 1, 10);
    const member = partyFollowPath.members[1];
    member.state = PartyFollowState.FollowingPath;
    member.trailTime = 0;
    member.sample.copy(member.cursor);
    walk(0, 1, 12.5);
    expect(member.state).toBe(PartyFollowState.FollowingPath);
    walk(0, 1, 5);
    expect([PartyFollowState.MovingToOffset, PartyFollowState.Offset]).toContain(member.state);
  });

  it("tells its scripts once about a door in the way, then takes a normal walk to it", () => {
    setup();
    mockObjects.set(77, { id: 77 });
    walk(0, 1, 12);
    area.walls.push({ minX: -6, maxX: 6, minY: 3.5, maxY: 3.8, id: 77 });
    first.position.set(0, 3, 0);
    const member = partyFollowPath.members[1];
    member.state = PartyFollowState.MovingToPath;
    member.sample.copy(first.position);
    member.leftAt.copy(first.position);
    member.stuckCounter = 0;
    const seen: unknown[] = [];
    first.onBlocked = () => { seen.push(ensureMovementState(first).blockingObject); };
    stand(1.4);
    expect(seen).toEqual([{ id: 77 }]);
    expect((first.actionQueue as unknown as any[])[0].kind).toBe("move");
    expect(first.position.y).toBeLessThan(3.5);
  });

  it("passes a stranger standing in the leader's tracks", () => {
    setup([{ minX: 1.4, maxX: 6, minY: 4, maxY: 60 }, { minX: -6, maxX: -1.4, minY: 4, maxY: 60 }]);
    walk(0, 1, 15);
    makeCreature(area, 50, 0, leader.position.y - 0.9);
    walk(0, 1, 20);
    stand(3);
    expect(apart(first, leader)).toBeLessThan(6);
    expect(apart(second, leader)).toBeLessThan(8);
  });
});

describe("finding the way in", () => {
  it("waits until the trail has a few points", () => {
    setup();
    partyFollowPath.reset(leader.position, 0);
    frame(0, 0, 0);
    expect(partyFollowPath.members[1].state).toBe(PartyFollowState.WaitingForPath);
    expect(first.position.y).toBe(-2);
  });

  it("walks there with a real move order when a wall is in between, then goes on following", () => {
    setup();
    walk(0, 1, 20);
    first.position.set(12, 0, 0);
    area.walls.push({ minX: 8, maxX: 9, minY: -30, maxY: 60 });
    frame(0, 0, 0);
    const member = partyFollowPath.members[1];
    expect([PartyFollowState.OffsetWaitDest, PartyFollowState.PathWaitDest]).toContain(member.state);
    const [move, check] = first.actionQueue as unknown as any[];
    expect(move.kind).toBe("move");
    expect(check.kind).toBe("check");
    expect(move.params[5]).toBe(1);
    expect(move.params[8]).toBe(30);
    expect(check.params.slice(0, 3)).toEqual(move.params.slice(0, 3));
    expect(check.params[6]).toBe(0.5);

    first.position.set(move.params[0], move.params[1], 0);
    first.actionQueue.splice(0, 2);
    walk(0, 1, 15);
    stand(3);
    expect(apart(first, leader)).toBeLessThan(5);
  });

  it("lets a new leader get seven metres away first", () => {
    setup();
    walk(0, 1, 20);
    stand(3);
    partyFollowPath.leaderChanged();
    const before = first.position.clone();
    const need = 7 - apart(first, leader);
    walk(0, 1, need - 0.4, 2);
    expect(first.position.distanceTo(before)).toBeLessThan(0.01);
    walk(0, 1, 4, 2);
    stand(1);
    expect(first.position.distanceTo(before)).toBeGreaterThan(1);
    expect(partyFollowPath.members[1].hold).toBe(false);
  });

  it("starts over when something else moved it", () => {
    setup();
    walk(0, 1, 20);
    stand(2);
    first.position.set(4, 10, 0);
    frame(0, 0, 0);
    expect(first.position.distanceTo(new Vector3(4, 10, 0))).toBeLessThan(0.5);
  });
});

describe("a follower at rest", () => {
  it("watches the leader with its head and turns its body only when the head can't reach", () => {
    setup();
    walk(0, 1, 20);
    stand(3);
    (first.setFacing as jest.Mock).mockClear();
    first.rotation.z = 0;
    stand(0.2);
    expect(first.lookAt).toHaveBeenLastCalledWith(leader);
    expect(first.setFacing).not.toHaveBeenCalled();
    // The leader off to its side.
    first.rotation.z = Math.atan2(-(leader.position.x - first.position.x), leader.position.y - first.position.y) + Math.PI / 2;
    stand(DT);
    expect(first.setFacing).toHaveBeenCalled();
  });
});

describe("followSpeed", () => {
  const owner = () => makeCreature(makeArea(), 9, 0, 0);
  function member(toGoal: number, speed = 0){
    partyFollowPath.reset(new Vector3());
    const m = partyFollowPath.members[1];
    m.goal.set(toGoal, 0, 0);
    m.speed = speed;
    return m;
  }

  it("runs when four metres or more behind, faster still from fifteen", () => {
    expect(followSpeed(owner(), member(4), 0).speed).toBeCloseTo(5.4 * 1.2);
    expect(followSpeed(owner(), member(15), 0).speed).toBeCloseTo(5.4 * 1.5);
    expect(followSpeed(owner(), member(5), 7).speed).toBeCloseTo(7 * 1.2);
  });

  it("matches the leader when close, a little slower within a metre", () => {
    expect(followSpeed(owner(), member(2), 3).speed).toBeCloseTo(3 * 1.2);
    expect(followSpeed(owner(), member(0.5), 3).speed).toBeCloseTo(3 * 0.9);
  });

  it("slows from its own speed to nearly a walk once the leader stands", () => {
    expect(followSpeed(owner(), member(2, 4), 0).cap).toBeCloseTo(4);
    expect(followSpeed(owner(), member(2, 1), 0).cap).toBeCloseTo(1.7 * 0.9);
  });

  it("has a floor for creatures that can't walk by themselves", () => {
    const slow = owner();
    slow.getRunSpeed = () => 0;
    expect(getEffectiveFollowRate(slow, true)).toBe(1);
  });
});

describe("follow distance", () => {
  it("comes from ranges.2da row 14 when close, 15 when far, a metre apart for the two", () => {
    expect(partyFollowPath.getSlotFollowDistance(1)).toBe(2);
    expect(partyFollowPath.getSlotFollowDistance(2)).toBe(4);
    mockGameState.PartyManager.FollowState = 1;
    expect(partyFollowPath.getSlotFollowDistance(1)).toBe(19);
  });
});
