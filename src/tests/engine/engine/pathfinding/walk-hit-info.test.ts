/**
 * WalkHitInfo AABB fill (G11).
 * @jest-environment node
 */
import { describe, expect, it } from "@jest/globals";
import { Vector3 } from "@math";
import {
  createWalkHitInfo,
  setHitInfoForAabb,
  WalkHitKind,
} from "@engine/pathfinding/walk-hit-info";

describe("setHitInfoForAabb (G11)", () => {
  it("fills Edge hit with objectId when segment crosses box", () => {
    const box = {
      min: new Vector3(1, -1, 0),
      max: new Vector3(2, 1, 2),
    };
    const hit = createWalkHitInfo();
    const ok = setHitInfoForAabb(
      box,
      new Vector3(0, 0, 0),
      new Vector3(3, 0, 0),
      hit,
      42
    );
    expect(ok).toBe(true);
    expect(hit.kind).toBe(WalkHitKind.Edge);
    expect(hit.objectId).toBe(42);
    expect(hit.hitPoint.x).toBeGreaterThanOrEqual(1);
    expect(hit.hitPoint.x).toBeLessThanOrEqual(2);
  });
});
