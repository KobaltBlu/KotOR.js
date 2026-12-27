/**
 * @jest-environment node
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";

jest.mock("@engine/runtime/GameState", () => ({
  GameState: {
    GameObjectManager: { GetObjectById: (): undefined => undefined },
    module: undefined as any,
  },
}));

jest.mock("@engine/pathfinding/walkLineClear", () => ({
  hasClearWalkLine: () => true,
}));

import { PathPoint } from "@engine/pathfinding/PathPoint";
import { smoothCornerOptimizeRestartable } from "@engine/pathfinding/cornerSmoothing";

describe("smoothCornerOptimizeRestartable", () => {
  function sharpPolyline(): PathPoint[] {
    // Sharp right-angle corners so the loop has work
    const coords = [
      [0, 0],
      [5, 0],
      [5, 5],
      [10, 5],
      [10, 10],
      [15, 10],
    ];
    return coords.map(([x, y]) => PathPoint.FromVector3(new Vector3(x, y, 0)));
  }

  it("zero-budget abort then resume completes", () => {
    const pts = sharpPolyline();
    const area = {} as any;

    const full = smoothCornerOptimizeRestartable(area, pts, undefined, {
      timeBudgetMs: 1e9,
    });
    expect(full.timedOut).toBe(false);

    const first = smoothCornerOptimizeRestartable(area, pts, undefined, {
      timeBudgetMs: 0,
    });
    expect(first.timedOut).toBe(true);
    expect(first.resume).toBeDefined();
    expect(first.resume!.cornerIndex).toBeGreaterThanOrEqual(1);

    const second = smoothCornerOptimizeRestartable(area, pts, undefined, {
      timeBudgetMs: 1e9,
      resume: first.resume,
    });
    expect(second.timedOut).toBe(false);
    expect(second.points.length).toBe(full.points.length);
  });

  const smooth = (coords: [number, number][]) => smoothCornerOptimizeRestartable(
    {} as any,
    coords.map(([x, y]) => PathPoint.FromVector3(new Vector3(x, y, 0))),
    undefined,
    { timeBudgetMs: 1e9 }
  ).points.map((p) => p.vector);

  it("cuts a hairpin turn", () => {
    const points = smooth([[0, 0], [5, 0], [0, 0.5]]);
    expect(Math.max(...points.map((p) => p.x))).toBeLessThan(5);
  });

  it("leaves a nearly straight joint alone", () => {
    const points = smooth([[0, 0], [5, 0], [10, 1]]);
    expect(points.map((p) => [p.x, p.y])).toEqual([[0, 0], [5, 0], [10, 1]]);
  });
});
