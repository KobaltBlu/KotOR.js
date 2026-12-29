/**
 * @jest-environment node
 *
 * The free-fly camera: mouse look turns by distance (not a capped rate), the
 * camera flies where it looks, and speed modifiers and the wheel behave.
 */
import { describe, expect, it } from "@jest/globals";
import { Euler, Quaternion, Vector3 } from "@math";
import {
  FLY_FAST, FLY_MAX_SPEED, FLY_MIN_SPEED, FLY_PITCH_MARGIN, FLY_SLOW,
  flyAngles, flyEase, flyLook, flySpeedAfterWheel, flyStep, flyTargetVelocity, flyTurnScale, type FlyInput,
} from "@engine/render/FlyCamera";

const still: FlyInput = { forward: 0, strafe: 0, raise: 0, fast: false, slow: false };
const HORIZON = Math.PI / 2;

describe("flyLook", () => {
  it("turns twice as far for twice the mouse movement", () => {
    const a = flyLook(0, HORIZON, 100, 0, 0.5);
    const b = flyLook(0, HORIZON, 200, 0, 0.5);
    expect(b.yaw).toBeCloseTo(a.yaw * 2, 6);
    expect(a.yaw).toBeLessThan(0);
  });

  it("looks up for upward mouse movement, up to just short of straight up", () => {
    expect(flyLook(0, HORIZON, 0, -50, 0.5).pitch).toBeGreaterThan(HORIZON);
    expect(flyLook(0, HORIZON, 0, -1e6, 0.5).pitch).toBeCloseTo(Math.PI - FLY_PITCH_MARGIN, 6);
    expect(flyLook(0, HORIZON, 0, 1e6, 0.5).pitch).toBeCloseTo(FLY_PITCH_MARGIN, 6);
  });
});

describe("flyAngles", () => {
  const view = (yaw: number, pitch: number) => new Quaternion().setFromEuler(new Euler(pitch, 0, yaw, "YZX"));
  const forward = (q: Quaternion) => new Vector3(0, 0, -1).applyQuaternion(q);

  it("gives back the view it was made from, all the way round", () => {
    for (let yaw = -Math.PI + 0.1; yaw < Math.PI; yaw += 0.3) {
      for (const pitch of [0.4, HORIZON, 2.5]) {
        const got = flyAngles(view(yaw, pitch));
        expect(got.yaw).toBeCloseTo(yaw, 5);
        expect(got.pitch).toBeCloseTo(pitch, 5);
      }
    }
  });

  it("looks the same way without the roll", () => {
    const rolled = view(2.4, 1.3).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.5));
    const got = flyAngles(rolled);
    expect(forward(view(got.yaw, got.pitch)).distanceTo(forward(rolled))).toBeLessThan(1e-5);
  });

  it("keeps the heading straight down", () => {
    const got = flyAngles(view(2.4, 0));
    expect(got.yaw).toBeCloseTo(2.4, 5);
    expect(got.pitch).toBeCloseTo(FLY_PITCH_MARGIN, 6);
  });
});

describe("flyTargetVelocity", () => {
  it("flies forward along the view, pitch included", () => {
    const level = flyTargetVelocity(0, HORIZON, { ...still, forward: 1 }, 10);
    expect(level.length()).toBeCloseTo(10, 5);
    expect(level.z).toBeCloseTo(0, 5);
    const up = flyTargetVelocity(0, HORIZON + 0.5, { ...still, forward: 1 }, 10);
    expect(up.z).toBeGreaterThan(0);
  });

  it("strafes at right angles to the view and rises straight up", () => {
    const forward = flyTargetVelocity(0.7, HORIZON, { ...still, forward: 1 }, 1);
    const right = flyTargetVelocity(0.7, HORIZON, { ...still, strafe: 1 }, 1);
    expect(forward.dot(right)).toBeCloseTo(0, 6);
    expect(flyTargetVelocity(0.7, 1, { ...still, raise: 1 }, 3).toArray()).toEqual([0, 0, 3]);
  });

  it("goes no faster on a diagonal, and applies fast and slow", () => {
    expect(flyTargetVelocity(0, HORIZON, { ...still, forward: 1, strafe: 1, raise: 1 }, 10).length()).toBeCloseTo(10, 5);
    expect(flyTargetVelocity(0, HORIZON, { ...still, forward: 1, fast: true }, 10).length()).toBeCloseTo(10 * FLY_FAST, 5);
    expect(flyTargetVelocity(0, HORIZON, { ...still, forward: 1, slow: true }, 10).length()).toBeCloseTo(10 * FLY_SLOW, 5);
  });
});

describe("flyStep", () => {
  it("eases toward the input and settles at rest", () => {
    const v = new Vector3();
    flyStep(v, 0, HORIZON, { ...still, forward: 1 }, 10, 1 / 60);
    expect(v.length()).toBeGreaterThan(0);
    expect(v.length()).toBeLessThan(10);
    for (let i = 0; i < 120; i++) flyStep(v, 0, HORIZON, { ...still, forward: 1 }, 10, 1 / 60);
    expect(v.length()).toBeCloseTo(10, 2);
    for (let i = 0; i < 120; i++) flyStep(v, 0, HORIZON, still, 10, 1 / 60);
    expect(v.length()).toBeCloseTo(0, 2);
  });
});

describe("flySpeedAfterWheel", () => {
  it("scales per notch within limits", () => {
    expect(flySpeedAfterWheel(10, 1)).toBeGreaterThan(10);
    expect(flySpeedAfterWheel(10, -1)).toBeLessThan(10);
    expect(flySpeedAfterWheel(10, 1000)).toBe(FLY_MAX_SPEED);
    expect(flySpeedAfterWheel(10, -1000)).toBe(FLY_MIN_SPEED);
  });
});

describe("arrow-key pan and tilt", () => {
  it("eases the rate up to the target and back to rest", () => {
    let rate = 0;
    rate = flyEase(rate, 1.2, 1 / 60);
    expect(rate).toBeGreaterThan(0);
    expect(rate).toBeLessThan(1.2);
    for (let i = 0; i < 120; i++) rate = flyEase(rate, 1.2, 1 / 60);
    expect(rate).toBeCloseTo(1.2, 3);
    for (let i = 0; i < 120; i++) rate = flyEase(rate, 0, 1 / 60);
    expect(rate).toBeCloseTo(0, 3);
  });

  it("speeds up with Shift and slows with Alt", () => {
    expect(flyTurnScale(false, false)).toBe(1);
    expect(flyTurnScale(true, false)).toBeGreaterThan(1);
    expect(flyTurnScale(false, true)).toBeLessThan(1);
  });
});
