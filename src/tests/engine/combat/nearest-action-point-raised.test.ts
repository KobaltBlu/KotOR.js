/**
 * @jest-environment node
 *
 * A use point is snapped to the walkable floor, and a snap that drifts far is
 * rejected as a bad shove. The drift is measured across the floor: the
 * Peragus mining-tunnel shaft console is an invisible placeable whose use
 * point sits 0.95 m above the floor, and measuring the drop as drift rejected
 * its 0.42 m snap, so the player walked at the console's own centre, never
 * came within use range, and stood there with the use queued.
 */
import { describe, expect, it } from "@jest/globals";
import { Vector3 } from "@math";
import { getPlaceableNearestActionPoint } from "@engine/combat/nearest-action-point";

function consoleAt(usePoint: Vector3, floor: Vector3) {
  const area = {
    isPointWalkable: (p: Vector3) => Math.abs(p.x - floor.x) < 1e-6 && Math.abs(p.y - floor.y) < 1e-6,
    getNearestWalkablePoint: () => floor.clone(),
  };
  return {
    position: usePoint.clone(),
    rotation: new Vector3(),
    area,
    syncWalkmeshMatrix: (): undefined => undefined,
    collisionManager: {
      walkmesh: {
        getRelativeUsePositionWorld: (_i: number, out: Vector3) => out.copy(usePoint),
      },
    },
  } as any;
}

describe("placeable use point on a raised console", () => {
  it("snaps down to the floor beside it instead of keeping the point in the air", () => {
    const use = new Vector3(-13.07, 26.87, 4.31);
    const floor = new Vector3(-13.37, 27.17, 3.36);
    const point = getPlaceableNearestActionPoint(consoleAt(use, floor), new Vector3(-14, 27.72, 3.36));
    expect(point.x).toBeCloseTo(floor.x);
    expect(point.y).toBeCloseTo(floor.y);
  });

  it("still rejects a snap that shoves the point a long way across the floor", () => {
    const use = new Vector3(0, 0, 0);
    const far = new Vector3(1.5, 0, 0);
    const point = getPlaceableNearestActionPoint(consoleAt(use, far), new Vector3(3, 0, 0));
    expect(point.x).toBeCloseTo(0);
    expect(point.y).toBeCloseTo(0);
  });
});
