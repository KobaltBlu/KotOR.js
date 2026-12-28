/**
 * Where a creature running from something heads: straight away if it can,
 * else the best of eight directions with a clear line.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";

jest.mock("@engine/combat/attackRange", () => ({
  getPathPersonalSpace: () => 0.5,
}));

let mockClear: (from: Vector3, to: Vector3) => boolean = () => true;

jest.mock("@engine/pathfinding/walkLineClear", () => ({
  WalkLineHitCode: { Ok: 1, NonWalk: 2, Creature: -3 },
  hasWalkLineClear: (_area: unknown, from: Vector3, to: Vector3) => {
    const ok = mockClear(from, to);
    return { ok, code: ok ? 1 : 2 };
  },
}));

import { findAwayVector } from "@engine/pathfinding/awayVector";

const creature = (): any => ({
  position: new Vector3(0, 0, 0),
  // The spot is used as found, not moved to the middle of the walkable ground.
  area: { getNearestWalkablePoint: () => new Vector3(99, 99, 0) },
});
const threat = new Vector3(5, 0, 0);

beforeEach(() => { mockClear = () => true; });

describe("findAwayVector", () => {
  it("heads straight away from the threat over open ground", () => {
    const dest = findAwayVector(creature(), threat, 10);
    expect(dest.x).toBeCloseTo(-10);
    expect(dest.y).toBeCloseTo(0);
  });

  it("shortens the way out by halves until it is clear of the wall", () => {
    // A wall 3 m behind, open nowhere else: 10 m and 5 m are blocked, 2.5 m is not.
    mockClear = (_from, to) => to.x > -3 && Math.abs(to.y) < 0.01 && to.x < 0;
    const dest = findAwayVector(creature(), threat, 10);
    expect(dest.x).toBeCloseTo(-2.5);
    expect(dest.y).toBeCloseTo(0);
  });

  it("turns aside when straight away is blocked at once", () => {
    // Nothing but the two sideways directions is open.
    mockClear = (_from, to) => Math.abs(to.x) < 0.01;
    const dest = findAwayVector(creature(), threat, 10);
    expect(dest.x).toBeCloseTo(0);
    expect(Math.abs(dest.y)).toBeCloseTo(10);
  });

  it("goes twice as far when one stretch still ends within range of the threat", () => {
    // Only the way past the threat is open: 10 m on ends 5 m beyond it, 20 m on is far enough.
    mockClear = (_from, to) => to.x > 0 && Math.abs(to.y) < 0.01;
    const dest = findAwayVector(creature(), threat, 10);
    expect(dest.x).toBeCloseTo(20);
  });

  it("stays put when every shorter way leads towards the threat", () => {
    mockClear = (_from, to) => to.x > 0 && to.x < 4 && Math.abs(to.y) < 0.01;
    const dest = findAwayVector(creature(), threat, 10);
    expect(dest.length()).toBeCloseTo(0);
  });
});
