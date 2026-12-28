/**
 * @jest-environment node
 *
 * TSL race crash scripts: a scrape along the side of an obstacle pushes the
 * swoop off it (SWMG_PlayerApplyForce), and telling a scrape from a head-on
 * crash needs the obstacle's real position (SWMG_GetPosition).
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";
import {
  applySwoopPlayerForce,
  scriptModelName,
  swoopDexterityModifier,
  swoopLateralAccel,
  swoopObstaclePosition,
} from "@engine/module/minigame/swoopScriptPhysics";

describe("SWMG_PlayerApplyForce", () => {
  it("replaces the sideways speed and the jump speed", () => {
    const mg = {
      jumpSpeed: 5,
      lateralAccel: 300,
      setJumpSpeed(v: number){ this.jumpSpeed = v; },
      physicsPrev: { acceleration: new Vector3(-2.4, 7, 1) },
      physicsNext: { acceleration: new Vector3(-2.4, 7, 1) },
    };
    applySwoopPlayerForce(mg, new Vector3(9, 30, 0));
    expect(mg.physicsPrev.acceleration.x).toBe(9);
    expect(mg.physicsNext.acceleration.x).toBe(9);
    expect(mg.jumpSpeed).toBe(0);
    expect(mg.lateralAccel).toBe(9);
    // Forward force does nothing: the track drives forward motion.
    expect(mg.physicsNext.acceleration.y).toBe(7);
    expect(mg.physicsNext.acceleration.z).toBe(1);
  });
});

describe("the name scripts get for a minigame object", () => {
  it("is the model's own name with its letter case", () => {
    expect(scriptModelName({ sourceModel: { geometryHeader: { modelName: "211TEL_MGM01\0\0junk" } } })).toBe("211TEL_MGM01");
    expect(scriptModelName(undefined)).toBe("");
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

describe("SWMG_SetLateralAccelerationPerSecond (TSL)", () => {
  it("scales the value by 30% per point of Dexterity modifier", () => {
    expect(swoopLateralAccel(50, 0)).toBeCloseTo(50);
    expect(swoopLateralAccel(50, 3)).toBeCloseTo(95);
    expect(swoopLateralAccel(300, 2)).toBeCloseTo(480);
    expect(swoopLateralAccel(50, -1)).toBeCloseTo(35);
  });

  it("reads the modifier from the player's Dexterity", () => {
    expect(swoopDexterityModifier({ getDEX: () => 16 })).toBe(3);
    expect(swoopDexterityModifier({ getDEX: () => 9 })).toBe(-1);
    expect(swoopDexterityModifier(undefined)).toBe(0);
  });

  it("a debilitated player keeps a penalty but loses a bonus", () => {
    expect(swoopDexterityModifier({ getDEX: () => 16, isDebilitated: () => true })).toBe(0);
    expect(swoopDexterityModifier({ getDEX: () => 8, isDebilitated: () => true })).toBe(-1);
  });
});
