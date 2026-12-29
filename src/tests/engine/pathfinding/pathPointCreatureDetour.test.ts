/**
 * A creature on a path point link makes the link as long as the walk round it.
 * @jest-environment node
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";

jest.mock("@engine/combat/attackRange", () => ({
  getPathPersonalSpace: () => 0.5,
  getCreaturePersonalSpace: () => 0.5,
}));

import { creatureDetourLength } from "@engine/pathfinding/pathPointCreatureDetour";
import type { GameObject } from "@engine/module/game-object/GameObject";

const standing = (x: number, y: number) => ({ position: new Vector3(x, y, 0) }) as unknown as GameObject;

describe("creatureDetourLength", () => {
  const from = new Vector3(0, 0, 0);
  const to = new Vector3(8, 0, 0);

  it("goes by a point both personal spaces to the left of the creature", () => {
    expect(creatureDetourLength(from, to, standing(4, 2))).toBeCloseTo(10, 6);
  });

  it("keeps to the left even when the right is shorter", () => {
    expect(creatureDetourLength(from, to, standing(4, 2)))
      .toBeGreaterThan(creatureDetourLength(to, from, standing(4, 2)));
  });
});
