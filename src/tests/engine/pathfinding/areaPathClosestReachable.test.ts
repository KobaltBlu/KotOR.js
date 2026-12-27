/**
 * Closest path point: an endpoint joins the PTH graph at the
 * nearest node whose straight line passes the walkmesh test — not the raw
 * nearest node (live end_m01ab: PTH 6 sat across a NonWalk console, so the
 * planned first hop cut through it, buildWalkPath failed every tick and the
 * player never moved to its attack target).
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";

/** Points only reached through a tight gap or a closed door. */
const tight: Vector3[] = [];
const walkClear = jest.fn<(area: unknown, from: Vector3, to: Vector3) => boolean>();

jest.mock("@engine/runtime/GameState", () => ({ GameState: {} }));
jest.mock("@engine/pathfinding/pathHopsClear", () => ({
  isWalkmeshLineClear: (area: unknown, from: Vector3, to: Vector3) =>
    walkClear(area, from, to),
  isWalkmeshEdgeWalkClear: (_area: unknown, _from: Vector3, to: Vector3) =>
    tight.includes(to),
}));

import { AreaPath } from "@engine/module/area/AreaPath";

function node(x: number, y: number){
  return { vector: new Vector3(x, y, 0) };
}

describe("AreaPath.getClosestReachablePathPoint", () => {
  beforeEach(() => { walkClear.mockReset(); tight.length = 0; });

  it("skips a nearer node behind NonWalk and picks the nearest reachable one", () => {
    const across = node(76.05, 72.86); // 4.04 away
    const nearest = node(80.25, 72.52); // 2.51 away, line blocked
    const reachable = node(80.26, 78.13); // 3.30 away, line clear
    const ctx = { points: [across, nearest, reachable], area: {} };
    walkClear.mockImplementation((_a, _f, to) => to === reachable.vector);
    const got = AreaPath.prototype.getClosestReachablePathPoint.call(
      ctx,
      new Vector3(79.52, 74.92, 0)
    );
    expect(got).toBe(reachable);
    // Nearest-first: tested 2.51 then 3.30, stopped before the 4.04 node.
    expect(walkClear.mock.calls.map((c) => c[2])).toEqual([nearest.vector, reachable.vector]);
  });

  it("returns the raw nearest when its line is clear", () => {
    const near = node(1, 0);
    const ctx = { points: [node(5, 0), near], area: {} };
    walkClear.mockReturnValue(true);
    expect(
      AreaPath.prototype.getClosestReachablePathPoint.call(ctx, new Vector3())
    ).toBe(near);
  });

  it("returns undefined when no node is reachable", () => {
    const ctx = { points: [node(1, 0), node(2, 0)], area: {} };
    walkClear.mockReturnValue(false);
    expect(
      AreaPath.prototype.getClosestReachablePathPoint.call(ctx, new Vector3())
    ).toBeUndefined();
  });

  it("prefers a farther node with a clear way over one behind a closed door", () => {
    const behindDoor = node(1, 0), open = node(8, 0);
    tight.push(behindDoor.vector);
    walkClear.mockImplementation((_a, _f, to) => to === open.vector);
    const pick = (points: unknown[]) => AreaPath.prototype.getClosestReachablePathPoint.call({ points, area: {} }, new Vector3());
    expect(pick([behindDoor, open])).toBe(open);
    expect(pick([behindDoor])).toBe(behindDoor);
  });

  it("looks beyond 32 blocked nodes, square by square", () => {
    const blocked = Array.from({ length: 40 }, (_, i) => node(i / 10, 0));
    const corner = node(9, 9), nearer = node(0, 11); // 12.7 and 11 away, but the first square ends at 10
    walkClear.mockImplementation((_a, _f, to) => to === corner.vector || to === nearer.vector);
    const got = AreaPath.prototype.getClosestReachablePathPoint.call({ points: [...blocked, nearer, corner], area: {} }, new Vector3());
    expect(got).toBe(corner);
  });
});
