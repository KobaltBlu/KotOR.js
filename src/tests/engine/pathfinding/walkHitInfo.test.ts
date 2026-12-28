/**
 * WalkHitInfo AABB fill (G11).
 * @jest-environment node
 */
import { describe, expect, it } from "@jest/globals";
import { Vector3 } from "@math";
import {
  createWalkHitInfo,
  setHitInfoForAabb,
  setHitInfoForCreature,
  WalkHitKind,
} from "@engine/pathfinding/walkHitInfo";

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

describe("setHitInfoForCreature", () => {
  const centre = new Vector3(5, 0, 0);

  it("touches the near side of the circle, with the normal facing the mover", () => {
    const hit = createWalkHitInfo();
    expect(setHitInfoForCreature(centre, 1, new Vector3(0, 0, 0), new Vector3(10, 0, 0), hit)).toBe(true);
    expect(hit.hitPoint.x).toBeCloseTo(4);
    expect(hit.normal.x).toBeCloseTo(-1);
    expect(hit.normal.y).toBeCloseTo(0);
  });

  it("off centre, takes the first of the two crossings", () => {
    const hit = createWalkHitInfo();
    setHitInfoForCreature(centre, 1, new Vector3(0, 0.6, 0), new Vector3(10, 0.6, 0), hit);
    expect(hit.hitPoint.x).toBeCloseTo(4.2);
    expect(hit.hitPoint.y).toBeCloseTo(0.6);
    expect(hit.normal.x).toBeCloseTo(-0.8);
  });
});
