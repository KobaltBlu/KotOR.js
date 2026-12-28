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

let mockReaches: (a: Vector3, b: Vector3) => boolean = () => true;
jest.mock("@engine/pathfinding/walkLineClear", () => ({
  hasClearWalkLine: (_area: unknown, a: Vector3, b: Vector3) => mockReaches(a, b),
}));

import {
  densifyPathPoints,
  densifyPathPointsRestartable,
  smoothSelectionRestartable,
} from "@engine/pathfinding/smoothNodeSelection";

describe("densifyPathPointsRestartable", () => {
  function longPolyline(n: number, spacing = 3): Vector3[] {
    const pts: Vector3[] = [];
    for(let i = 0; i < n; i++){
      pts.push(new Vector3(i * spacing, 0, 0));
    }
    return pts;
  }

  it("matches sync densifyPathPoints when uninterrupted", () => {
    const src = longPolyline(6, 6);
    const full = densifyPathPoints(src, 1.0, 5.0);
    const sliced = densifyPathPointsRestartable(src, 1.0, 5.0);
    expect(sliced.timedOut).toBe(false);
    expect(sliced.densifyStackDepth).toBe(-1);
    expect(sliced.points.length).toBe(full.length);
    for(let i = 0; i < full.length; i++){
      expect(sliced.points[i].distanceTo(full[i])).toBeLessThan(1e-6);
    }
  });

  it("mid-edge abort then resume matches full densify", () => {
    const src = longPolyline(5, 8);
    const full = densifyPathPoints(src, 1.0, 5.0);

    let calls = 0;
    const first = densifyPathPointsRestartable(src, 1.0, 5.0, {
      shouldAbort: () => {
        calls++;
        return calls > 3;
      },
    });
    expect(first.timedOut).toBe(true);
    expect(first.points.length).toBeLessThan(full.length);

    const second = densifyPathPointsRestartable(src, 1.0, 5.0, {
      working: first.points,
      srcIndex: first.srcIndex,
      densifyStack: first.densifyStack,
      densifyStackDepth: first.densifyStackDepth,
    });
    expect(second.timedOut).toBe(false);
    expect(second.points.length).toBe(full.length);
    for(let i = 0; i < full.length; i++){
      expect(second.points[i].distanceTo(full[i])).toBeLessThan(1e-6);
    }
  });
});

describe("smoothing round a corner", () => {
  it("splits a leg back from its far end, so the odd piece comes first", () => {
    const xs = densifyPathPoints([new Vector3(0, 0, 0), new Vector3(5.5, 0, 0)], 1, 5).map((p) => p.x);
    expect(xs.map((x) => +x.toFixed(6))).toEqual([0, 0.5, 1.5, 2.5, 3.5, 4.5, 5.5]);
  });

  it("cuts the corner once past the wall, without walking to the corner point", () => {
    // A wall at x = 4 that ends at y = 6: sight lines may not cross it below that.
    mockReaches = (a, b) => {
      if((a.x - 4) * (b.x - 4) >= 0) return true;
      const t = (4 - a.x) / (b.x - a.x);
      return a.y + (b.y - a.y) * t > 6;
    };
    const route = [new Vector3(0, 0, 0), new Vector3(0, 10, 0), new Vector3(8, 10, 0)];
    const points = smoothSelectionRestartable({} as any, route).points;
    mockReaches = () => true;
    const length = points.slice(1).reduce((sum, p, i) => sum + p.distanceTo(points[i]), 0);
    expect(points[points.length - 1].x).toBe(8);
    expect(length).toBeLessThan(16);
  });
});

describe("smoothSelectionRestartable densify resume", () => {
  it("zero-budget abort then full budget completes same endpoint count", () => {
    const pts: Vector3[] = [];
    for(let i = 0; i < 8; i++){
      pts.push(new Vector3(i * 6, 0, 0));
    }
    const area = {} as any;

    const full = smoothSelectionRestartable(area, pts, undefined, {
      timeBudgetMs: 1e9,
    });
    expect(full.timedOut).toBe(false);

    const first = smoothSelectionRestartable(area, pts, undefined, {
      timeBudgetMs: 0,
    });
    expect(first.timedOut).toBe(true);
    expect(first.resume).toBeDefined();

    const second = smoothSelectionRestartable(area, pts, undefined, {
      timeBudgetMs: 1e9,
      resume: first.resume,
    });
    expect(second.timedOut).toBe(false);
    expect(second.points.length).toBe(full.points.length);
  });
});
