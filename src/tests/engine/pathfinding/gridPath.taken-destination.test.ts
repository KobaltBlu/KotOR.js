/**
 * A walk to a spot somebody stands on is given up at once, not after trying
 * every way there.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";
import { GameObjectType } from "@core/enums/module/GameObjectType";

jest.mock("@engine/runtime/GameState", () => ({ GameState: { PartyManager: { party: [] as unknown[] } } }));
jest.mock("@engine/combat/attackRange", () => ({ getPathPersonalSpace: () => 0.5, getCreaturePersonalSpace: () => 0.5 }));
const mockLines = jest.fn(() => ({ ok: true }));
jest.mock("@engine/pathfinding/walkLineClear", () => ({
  hasClearWalkLine: () => false,
  hasWalkLineClear: () => mockLines(),
}));
jest.mock("@engine/pathfinding/smoothNodeSelection", () => ({ smoothSelection: (_area: unknown, world: Vector3[]) => world }));

import { buildGridPath } from "@engine/pathfinding/gridPath";

const person = (id: number, x: number, y: number) => ({ id, objectType: GameObjectType.Creature, position: new Vector3(x, y, 0), isDead: () => false });

function plan(from: Vector3, to: Vector3, others: any[]){
  const walker: any = person(1, from.x, from.y);
  const area: any = { creatures: [walker, ...others] };
  return buildGridPath(area, from, to, { owner: walker, personalSpace: 0.5 });
}

describe("a walk to a spot somebody stands on", () => {
  beforeEach(() => mockLines.mockClear());

  it("is given up without a search", () => {
    expect(plan(new Vector3(0, 0, 0), new Vector3(6, 0, 0), [person(2, 6.3, 0)])).toBeUndefined();
    expect(mockLines).not.toHaveBeenCalled();
  });

  it("is still planned when the spot is free", () => {
    const way = plan(new Vector3(0, 0, 0), new Vector3(6, 0, 0), [person(2, 6, 1.2)]);
    expect(way?.[way.length - 1].distanceTo(new Vector3(6, 0, 0))).toBeCloseTo(0);
  });

  it("is still searched by a walker who starts just as close to that person", () => {
    plan(new Vector3(0.6, 0, 0), new Vector3(-0.6, 0.7, 0), [person(2, 0, 0)]);
    expect(mockLines).toHaveBeenCalled();
  });
});
