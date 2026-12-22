/**
 * A door's action point is one of its walkmesh use positions. The 10 m
 * transition line only stands in for a door that has none: on TSL 001EBO's
 * garage door its end lay beside the lift, so a creature told to open the
 * door walked there, was still out of use range, and walked there again
 * forever.
 * @jest-environment node
 */
import { describe, expect, it } from "@jest/globals";
import { Line3, Vector3 } from "@math";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { getDoorNearestActionPoint } from "@engine/combat/nearestActionPoint";
import type { Door } from "@engine/module/door/Door";

function makeDoor(usePositions: Vector3[]): Door {
  const door: any = {
    objectType: GameObjectType.Door,
    position: new Vector3(0, 0, 0),
    area: { isPointWalkable: () => true },
    syncWalkmeshMatrix: () => {},
    transitionLine: new Line3(new Vector3(-5, 0, 0), new Vector3(5, 0, 0)),
    collisionManager: {
      walkmesh: {
        getRelativeUsePositionWorld: (index: 1 | 2) => usePositions[index - 1],
      },
    },
  };
  return door as Door;
}

describe("getDoorNearestActionPoint", () => {
  it("picks the nearer use position, not the end of the transition line", () => {
    const door = makeDoor([new Vector3(0, -1, 0), new Vector3(0, 1, 0)]);
    const point = getDoorNearestActionPoint(door, new Vector3(-6, 2, 0));
    expect(point.x).toBeCloseTo(0);
    expect(point.y).toBeCloseTo(1);
  });

  it("falls back to the transition line when the door has no use positions", () => {
    const door = makeDoor([]);
    const point = getDoorNearestActionPoint(door, new Vector3(2, 3, 0));
    expect(point.x).toBeCloseTo(2);
    expect(point.y).toBeCloseTo(0);
  });
});
