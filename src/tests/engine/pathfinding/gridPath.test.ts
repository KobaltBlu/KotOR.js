/**
 * buildGridPath grid DFS (G3).
 * @jest-environment node
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";

jest.mock("@engine/combat/attackRange", () => ({
  getPathPersonalSpace: () => 0.5,
  getCreaturePersonalSpace: () => 0.5,
}));

jest.mock("@engine/pathfinding/walkLineClear", () => ({
  hasClearWalkLine: (
    area: { isPointWalkable?: (p: Vector3) => boolean },
    a: Vector3,
    b: Vector3
  ) => {
    const steps = 10;
    for(let i = 1; i <= steps; i++){
      const t = i / steps;
      const p = new Vector3(
        a.x + (b.x - a.x) * t,
        a.y + (b.y - a.y) * t,
        0
      );
      if(area.isPointWalkable && !area.isPointWalkable(p)){
        return false;
      }
    }
    return true;
  },
  hasWalkLineClear: (
    area: { isPointWalkable?: (p: Vector3) => boolean; stepCalls?: string[] },
    a: Vector3,
    b: Vector3
  ) => {
    area.stepCalls?.push(`${a.x.toFixed(3)},${a.y.toFixed(3)}>${b.x.toFixed(3)},${b.y.toFixed(3)}`);
    // A stride can be many cells long: sample it finely enough to see a thin wall.
    const steps = Math.max(8, Math.ceil(a.distanceTo(b) / 0.2));
    for(let i = 1; i <= steps; i++){
      const t = i / steps;
      const p = new Vector3(
        a.x + (b.x - a.x) * t,
        a.y + (b.y - a.y) * t,
        0
      );
      if(area.isPointWalkable && !area.isPointWalkable(p)){
        return { ok: false, code: 2, clearT: (i - 1) / steps, clearPoint: p };
      }
    }
    return { ok: true, code: 1, clearT: 1, clearPoint: b.clone() };
  },
}));

jest.mock("@engine/pathfinding/smoothNodeSelection", () => ({
  smoothSelection: (_area: unknown, world: Vector3[]) => world,
}));

const mockCapsule = jest.fn((..._args: any[]) => ({ clear: true }));
jest.mock("@engine/pathfinding/creatureCapsuleClear", () => ({
  isCreatureCapsuleClear: (...args: unknown[]) => mockCapsule(...args),
}));

import { buildGridPath, getGridStepTolerance } from "@engine/pathfinding/gridPath";
import type { Area } from "@engine/module/area/Area";

/** L-corridor: blocked strip at y≈0 for x in (1.5, 3.5); go around via y=2. */
function makeLCorridorArea(): Area {
  return {
    isPointWalkable: (p: Vector3) => {
      if(p.x > 1.5 && p.x < 3.5 && Math.abs(p.y) < 0.75){
        return false;
      }
      return true;
    },
    getNearestWalkablePoint: (p: Vector3) => p.clone(),
  } as unknown as Area;
}

describe("buildGridPath GridDFS (G3)", () => {
  it("finds a path through an empty-PTH L-corridor", () => {
    const area = makeLCorridorArea();
    const origin = new Vector3(0, 0, 0);
    const dest = new Vector3(5, 0, 0);
    const path = buildGridPath(area, origin, dest, { personalSpace: 0.5 });
    expect(path).toBeDefined();
    expect(path!.length).toBeGreaterThanOrEqual(2);
    expect(path![path!.length - 1].distanceTo(dest)).toBeLessThan(0.5);
    // Must leave the blocked mid-line somehow (lateral detour)
    const maxAbsY = path!.reduce((m, p) => Math.max(m, Math.abs(p.y)), 0);
    expect(maxAbsY).toBeGreaterThan(0.4);
  });

  it("returns undefined when dest is unreachable", () => {
    // Entire plane non-walkable except origin — dest and corridor blocked
    const area = {
      isPointWalkable: (p: Vector3) =>
        Math.hypot(p.x, p.y) < 0.2,
      getNearestWalkablePoint: (p: Vector3) => p.clone(),
    } as unknown as Area;
    // Override hasClearWalkLine mock: origin→dest must not snap
    const path = buildGridPath(
      area,
      new Vector3(0, 0, 0),
      new Vector3(10, 0, 0),
      { personalSpace: 0.5 }
    );
    expect(path).toBeUndefined();
  });

  it("does not accept partial clearT across a NonWalk strip", () => {
    // Thin non-walk band; endpoints walkable — old canStep used clearT>=0.85
    const area = {
      isPointWalkable: (p: Vector3) =>
        !(p.x > 2.2 && p.x < 2.8 && Math.abs(p.y) < 0.5),
      getNearestWalkablePoint: (p: Vector3) => p.clone(),
    } as unknown as Area;
    const path = buildGridPath(
      area,
      new Vector3(0, 0, 0),
      new Vector3(5, 0, 0),
      { personalSpace: 0.5 }
    );
    expect(path).toBeDefined();
    // Every consecutive hop must stay on walkable samples (no chord through the strip)
    for(let i = 0; i < path!.length - 1; i++){
      const a = path![i];
      const b = path![i + 1];
      for(let s = 1; s <= 8; s++){
        const t = s / 8;
        const p = new Vector3(
          a.x + (b.x - a.x) * t,
          a.y + (b.y - a.y) * t,
          0
        );
        expect(area.isPointWalkable(p)).toBe(true);
      }
    }
  });

  it("tests each grid step once per plot, however often the step budget grows", () => {
    // A wall the corridor cannot get round, so every budget is tried.
    const stepCalls: string[] = [];
    const area = {
      stepCalls,
      isPointWalkable: (p: Vector3) => !(p.x > 2.2 && p.x < 2.8),
      getNearestWalkablePoint: (p: Vector3) => p.clone(),
    } as unknown as Area;
    const path = buildGridPath(area, new Vector3(0, 0, 0), new Vector3(5, 0, 0), { personalSpace: 0.5 });
    expect(path).toBeUndefined();
    expect(stepCalls.length).toBeGreaterThan(0);
    expect(new Set(stepCalls).size).toBe(stepCalls.length);
  });

  it("goes round a creature standing in the way", () => {
    const body = new Vector3(2.5, 0, 0);
    const near = (a: Vector3, b: Vector3) => {
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const t = Math.max(0, Math.min(1, ((body.x - a.x) * (b.x - a.x) + (body.y - a.y) * (b.y - a.y)) / (len * len)));
      return Math.hypot(a.x + (b.x - a.x) * t - body.x, a.y + (b.y - a.y) * t - body.y) < 0.9;
    };
    mockCapsule.mockImplementation((_area: unknown, a: Vector3, b: Vector3) => ({ clear: !near(a, b) }));
    // The direct line has to be blocked for the search to start at all.
    const area = {
      isPointWalkable: (p: Vector3) => !(Math.abs(p.x - 2.5) < 0.2 && Math.abs(p.y) < 0.2),
    } as unknown as Area;
    const path = buildGridPath(area, new Vector3(0, 0, 0), new Vector3(5, 0, 0), { personalSpace: 0.5 });
    mockCapsule.mockImplementation(() => ({ clear: true }));
    expect(path).toBeDefined();
    for(let i = 0; i < path!.length - 1; i++) expect(near(path![i], path![i + 1])).toBe(false);
  });

  it("ends at the destination itself unless the move may stop short of it", () => {
    const area = makeLCorridorArea();
    const dest = new Vector3(5, 0, 0);
    const exact = buildGridPath(area, new Vector3(0, 0, 0), dest, { personalSpace: 0.5 })!;
    expect(exact[exact.length - 1].distanceTo(dest)).toBeCloseTo(0);
    const short = buildGridPath(area, new Vector3(0, 0, 0), dest, { personalSpace: 0.5, range: 1.6 })!;
    const left = short[short.length - 1].distanceTo(dest);
    expect(left).toBeGreaterThan(0.1);
    expect(left).toBeLessThanOrEqual(1.6);
  });

  it("gives up on a detour far longer than the straight way", () => {
    // Round the wall means about 20 m to the side for a 5 m walk.
    const area = {
      isPointWalkable: (p: Vector3) => !(p.x > 2.2 && p.x < 2.8 && Math.abs(p.y) < 20),
    } as unknown as Area;
    expect(buildGridPath(area, new Vector3(0, 0, 0), new Vector3(5, 0, 0), { personalSpace: 0.5 })).toBeUndefined();
  });

  it("turns the arrival distance into whole personal spaces", () => {
    expect(getGridStepTolerance(0, 0.5)).toBe(0);
    expect(getGridStepTolerance(1.6, 0.5)).toBe(3);
    expect(getGridStepTolerance(2.7, 0)).toBe(2);
  });
});
