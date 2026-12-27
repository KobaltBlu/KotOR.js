/**
 * A straight walk up a long hill: only walls end it, not the total climb.
 * @jest-environment node
 */
import { expect, it, jest } from "@jest/globals";
import { Triangle, Vector3 } from "@math";

jest.mock("@engine/runtime/GameState", () => ({ GameState: {} }));

import { clippedLineSegmentWalkable } from "@engine/pathfinding/clippedLineSegment";
import type { Area } from "@engine/module/area/Area";

it("climbs any height and reports the lowest and highest ground on the way", () => {
  // One slope, 40 m long and 10 m high.
  const vertices = [new Vector3(0, -50, 0), new Vector3(80, 0, 20), new Vector3(0, 50, 0)];
  const triangle = new Triangle(vertices[0], vertices[1], vertices[2]);
  const face = {
    walk: true, a: 0, b: 1, c: 2, triangle, walkmesh: { vertices }, adjacentWalkableFaces: {},
    pointInFace2d: (p: Vector3) => p.x >= 0 && Math.abs(p.y) <= 50 * (1 - p.x / 80),
  };
  const area = { walkFaces: [face] } as unknown as Area;
  const line = clippedLineSegmentWalkable(area, new Vector3(1, 0, 0.25), new Vector3(41, 0, 10.25));
  expect(line.ok).toBe(true);
  expect(line.minZ).toBeCloseTo(0.25);
  expect(line.maxZ).toBeCloseTo(10.25);
});
