/**
 * @jest-environment node
 *
 * TSL race crash scripts: a scrape along the side of an obstacle pushes the
 * swoop off it (SWMG_PlayerApplyForce), and telling a scrape from a head-on
 * crash needs the obstacle's real position (SWMG_GetPosition).
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";
import { applySwoopPlayerForce, swoopObstaclePosition } from "@engine/module/minigame/swoopScriptPhysics";

describe("SWMG_PlayerApplyForce", () => {
  it("replaces the sideways speed and the jump speed", () => {
    const mg = {
      jumpSpeed: 5,
      setJumpSpeed(v: number){ this.jumpSpeed = v; },
      physicsPrev: { acceleration: new Vector3(-2.4, 7, 1) },
      physicsNext: { acceleration: new Vector3(-2.4, 7, 1) },
    };
    applySwoopPlayerForce(mg, new Vector3(9, 30, 0));
    expect(mg.physicsPrev.acceleration.x).toBe(9);
    expect(mg.physicsNext.acceleration.x).toBe(9);
    expect(mg.jumpSpeed).toBe(0);
    // Forward force does nothing: the track drives forward motion.
    expect(mg.physicsNext.acceleration.y).toBe(7);
    expect(mg.physicsNext.acceleration.z).toBe(1);
  });
});

describe("SWMG_GetPosition for an obstacle", () => {
  it("is where its model sits in the world", () => {
    const model = {
      updateWorldMatrix: jest.fn(),
      getWorldPosition: (out: Vector3) => out.set(-15.08, 69.93, 108.94),
    };
    const pos = swoopObstaclePosition({ models: [model] });
    expect(model.updateWorldMatrix).toHaveBeenCalledWith(true, false);
    expect([pos.x, pos.y, pos.z]).toEqual([-15.08, 69.93, 108.94]);
  });

  it("is 0,0,0 for an obstacle with no model", () => {
    const pos = swoopObstaclePosition({ models: [] }, new Vector3(1, 2, 3));
    expect([pos.x, pos.y, pos.z]).toEqual([0, 0, 0]);
  });
});
