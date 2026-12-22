/**
 * Smoothing asks each line-of-sight question once per call.
 * @jest-environment node
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";

type LosArea = { calls: string[]; blocked: (a: Vector3, b: Vector3) => boolean };

jest.mock("@engine/pathfinding/walkLineClear", () => ({
  hasClearWalkLine: (area: LosArea, a: Vector3, b: Vector3) => {
    area.calls.push(`${a.x},${a.y}>${b.x},${b.y}`);
    return !area.blocked(a, b);
  },
}));

import { smoothSelectNodes, smoothSelectionRestartable } from "@engine/pathfinding/smoothNodeSelection";
import type { Area } from "@engine/module/area/Area";

/** A U-shaped route around a wall at x = 5, y < 8: sight lines may not cross it. */
function uRoute(): Vector3[] {
  return [
    new Vector3(0, 0, 0), new Vector3(0, 10, 0), new Vector3(10, 10, 0), new Vector3(10, 0, 0),
  ];
}

function makeArea(): LosArea {
  return {
    calls: [],
    blocked: (a, b) => {
      if((a.x - 5) * (b.x - 5) >= 0) return false;
      const t = (5 - a.x) / (b.x - a.x);
      return a.y + (b.y - a.y) * t < 8;
    },
  };
}

describe("smoothSelectionRestartable line-of-sight cache", () => {
  it("never repeats a sight-line test within one call", () => {
    const cachedArea = makeArea();
    const cached = smoothSelectionRestartable(cachedArea as unknown as Area, uRoute()).points;
    expect(cached[0].toArray()).toEqual([0, 0, 0]);
    expect(cached[cached.length - 1].toArray()).toEqual([10, 0, 0]);
    expect(cachedArea.calls.length).toBeGreaterThan(0);
    expect(new Set(cachedArea.calls).size).toBe(cachedArea.calls.length);
  });

  it("matches two uncached string-pulls of the same polyline", () => {
    const area = makeArea();
    const dense: Vector3[] = [];
    const route = uRoute();
    for(let i = 0; i < route.length - 1; i++){
      for(let k = 0; k < 10; k++) dense.push(new Vector3().lerpVectors(route[i], route[i + 1], k / 10));
    }
    dense.push(route[route.length - 1].clone());

    const once = smoothSelectNodes(area as unknown as Area, dense);
    const twice = smoothSelectNodes(area as unknown as Area, once);
    const withCache = new Map();
    const c1 = smoothSelectNodes(area as unknown as Area, dense, undefined, undefined, withCache);
    const c2 = smoothSelectNodes(area as unknown as Area, c1, undefined, undefined, withCache);
    expect(c2.map((p) => [p.x, p.y])).toEqual(twice.map((p) => [p.x, p.y]));
    // The second cached pull asks nothing new.
    const before = area.calls.length;
    smoothSelectNodes(area as unknown as Area, c1, undefined, undefined, withCache);
    expect(area.calls.length).toBe(before);
  });
});
