/**
 * The leader's trail.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";

const mockParty: any[] = [];
jest.mock("@engine/runtime/GameState", () => ({
  GameState: {
    PartyManager: {
      party: mockParty,
      getFormationOffsets: () => [{ x: 0, y: 0 }, { x: 1.5, y: -0.7 }, { x: -1.5, y: 0.8 }],
    },
  },
}));

/** Lines from one side of this to the other are blocked. */
let mockWallX: number | undefined;
jest.mock("@engine/pathfinding/partyFollowLine", () => ({
  followLineClear: (_area: unknown, _owner: unknown, a: Vector3, b: Vector3) =>
    mockWallX === undefined || (a.x - mockWallX) * (b.x - mockWallX) > 0 || a.y > 5 || b.y > 5,
}));
jest.mock("@engine/pathfinding/openWalkLocation", () => ({
  findOpenWalkLocation: (_area: unknown, center: Vector3, out: Vector3) => { out.copy(center); return true; },
}));

import { ActionType } from "@core/enums/actions/ActionType";
import { PartyFollowPath, FOLLOW_RING_SIZE } from "@engine/pathfinding/PartyFollowPath";
import type { Area } from "@engine/module/area/Area";
import type { Creature } from "@engine/module/creature/Creature";

const area = {} as Area;

function walker(){
  return { position: new Vector3(), rotation: { z: 0 } } as unknown as Creature;
}

function trail(ring: PartyFollowPath, leader: Creature, points: [number, number][]){
  for(const [x, y] of points){
    leader.position.set(x, y, 0);
    ring.processPoint(leader, area);
  }
}

beforeEach(() => {
  mockParty.length = 0;
  mockWallX = undefined;
});

describe("recording the leader", () => {
  it("takes a point every half metre", () => {
    const ring = new PartyFollowPath();
    trail(ring, walker(), [[0, 0], [0, 0.3], [0, 0.49], [0, 0.5], [0, 0.8], [0, 1.01]]);
    expect(ring.count).toBe(3);
    expect(ring.newest().y).toBeCloseTo(1.01);
  });

  it("adds the last place in sight when the leader rounds a corner", () => {
    mockWallX = 1;
    const ring = new PartyFollowPath();
    trail(ring, walker(), [[0, 4], [0.9, 5.1], [1.2, 4.9]]);
    // 0.9,5.1 sees both; from there the trail goes on.
    expect(ring.points.slice(0, ring.writeHead).map((p) => p.x)).toEqual([0, 0.9]);
    const other = new PartyFollowPath();
    trail(other, walker(), [[0, 4], [0.2, 4.1], [1.2, 4.2]]);
    expect(other.points.slice(0, other.writeHead).map((p) => p.x)).toEqual([0, 0.2, 1.2]);
  });

  it("starts with two spots behind the leader when it arrives somewhere", () => {
    const ring = new PartyFollowPath();
    const leader = walker();
    leader.position.set(10, 10, 0);
    ring.reset(leader.position, 0, area, leader);
    expect(ring.points.slice(0, 3).map((p) => [p.x, p.y])).toEqual([[10, 8.5], [10, 7], [10, 10]]);
  });

  it("keeps a follower with other orders at its goal", () => {
    const ring = new PartyFollowPath();
    const leader = walker();
    const busy = { actionQueue: [{ type: ActionType.ActionMoveToPoint }] };
    const following = { actionQueue: [{ type: ActionType.ActionFollowLeader }] };
    mockParty.push(leader, busy, following);
    ring.members[1].goal.set(3, 0, 0);
    ring.members[1].goalIndex = 2;
    ring.members[2].goal.set(3, 0, 0);
    ring.members[2].goalIndex = 2;
    trail(ring, leader, [[0, 0], [1, 0], [2, 0]]);
    expect(ring.members[1].cursorIndex).toBe(2);
    expect(ring.members[2].cursorIndex).toBe(0);
  });
});

describe("walking back along the trail", () => {
  it("finds the point that far behind, and the trail point after it", () => {
    const ring = new PartyFollowPath();
    trail(ring, walker(), [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2]]);
    const out = new Vector3();
    const index = { value: -1 };
    expect(ring.getPointBackFromStart(2.5, out, index)).toBe(true);
    expect([out.x, out.y]).toEqual([1.5, 0]);
    expect(index.value).toBe(2);
  });

  it("stops at a follower's own place, and fails when the trail is too short", () => {
    const ring = new PartyFollowPath();
    trail(ring, walker(), [[0, 0], [1, 0], [2, 0], [3, 0]]);
    const out = new Vector3();
    const index = { value: -1 };
    expect(ring.getPointBackFromStart(2.5, out, index, 2)).toBe(true);
    expect(out.x).toBe(2);
    expect(ring.getPointBackFromStart(9, out, index)).toBe(false);
  });
});

describe("advancing along the trail", () => {
  it("goes round corners by the distance given, and no further than the goal", () => {
    const ring = new PartyFollowPath();
    trail(ring, walker(), [[0, 0], [2, 0], [2, 2], [2, 4]]);
    const member = ring.members[1];
    member.cursor.set(1, 0, 0);
    member.cursorIndex = 1;
    member.goal.set(2, 3, 0);
    member.goalIndex = 3;
    const out = new Vector3();
    const index = { value: 0 };
    ring.advancePointOnPath(1.5, member, out, index);
    expect([out.x, out.y]).toEqual([2, 0.5]);
    expect(index.value).toBe(2);
    ring.advancePointOnPath(4, member, out, index);
    expect([out.x, out.y]).toEqual([2, 3]);
  });
});

describe("the side spots", () => {
  it("turn with the trail", () => {
    const ring = new PartyFollowPath();
    const out = new Vector3();
    ring.applyFormationLateral(1, { x: 5, y: 5, z: 0 }, 0, out);
    expect([out.x, out.y]).toEqual([6.5, 4.3]);
    ring.applyFormationLateral(1, { x: 5, y: 5, z: 0 }, Math.PI / 2, out);
    expect(out.x).toBeCloseTo(5.7);
    expect(out.y).toBeCloseTo(6.5);
  });
});

describe("straightening the trail", () => {
  it("cuts a zigzag to a straight line of one-metre steps, ending at the leader", () => {
    const ring = new PartyFollowPath();
    trail(ring, walker(), [[0, 0], [1, 1], [-1, 2], [1, 3], [0, 4.5]]);
    ring.smoothFollowPath(area, walker());
    const kept = ring.points.slice(0, ring.writeHead);
    expect(kept.map((p) => p.x)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(kept.map((p) => p.y)).toEqual([0, 1, 2, 3, 4, 4.5]);
    expect(ring.count).toBe(6);
    expect(kept[2].bearing).toBeCloseTo(0);
  });

  it("keeps the corner a wall makes necessary", () => {
    mockWallX = 1;
    const ring = new PartyFollowPath();
    trail(ring, walker(), [[0, 0], [0, 3], [0, 6], [2, 6], [2, 3], [2, 0]]);
    ring.smoothFollowPath(area, walker());
    const kept = ring.points.slice(0, ring.writeHead);
    expect(kept.some((p) => p.y > 5)).toBe(true);
    expect(kept[kept.length - 1]).toMatchObject({ x: 2, y: 0 });
  });

  it("never holds more than the ring", () => {
    const ring = new PartyFollowPath();
    const leader = walker();
    trail(ring, leader, Array.from({ length: 300 }, (_v, i) => [0, i * 0.6] as [number, number]));
    expect(ring.count).toBe(FOLLOW_RING_SIZE);
    ring.members[1].cursorIndex = ring.members[2].cursorIndex = ring.writeHead;
    ring.smoothFollowPath(area, leader);
    expect(ring.count).toBeLessThanOrEqual(FOLLOW_RING_SIZE);
    expect(ring.newest().y).toBeCloseTo(299 * 0.6);
  });
});
