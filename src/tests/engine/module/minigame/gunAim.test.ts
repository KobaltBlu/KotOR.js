/**
 * @jest-environment node
 *
 * When a minigame gun may fire at the player (both games): within range, and
 * within the horizontal and vertical limits measured from the gun's mount.
 */
import { describe, expect, it } from '@jest/globals';
import { MathUtils, Quaternion, Vector3 } from '@math';
import { gunAimAt, gunTurn, isWithinSpread } from '@engine/module/minigame/gunAim';

const origin = new Vector3();
const zAxis = new Vector3(0, 0, 1);
const turnedBy = (degrees: number) => new Quaternion().setFromAxisAngle(zAxis, MathUtils.degToRad(degrees));

describe('gunAimAt', () => {
  it('reads a target straight ahead (+Y) as no turn', () => {
    const aim = gunAimAt(origin, new Quaternion(), new Vector3(0, 50, 0));
    expect(aim.yaw).toBeCloseTo(0);
    expect(aim.pitch).toBeCloseTo(0);
    expect(aim.distance).toBeCloseTo(50);
  });

  it('turns left for positive yaw and up for positive pitch', () => {
    expect(gunAimAt(origin, undefined, new Vector3(-10, 10, 0)).yaw).toBeCloseTo(45);
    expect(gunAimAt(origin, undefined, new Vector3(10, 10, 0)).yaw).toBeCloseTo(-45);
    expect(gunAimAt(origin, undefined, new Vector3(0, 10, 10)).pitch).toBeCloseTo(45);
  });

  it('measures pitch against the flat distance, sideways part included', () => {
    expect(gunAimAt(origin, undefined, new Vector3(30, 40, 50)).pitch).toBeCloseTo(45);
  });

  it('measures from the mount, however the ship is turned', () => {
    const aim = gunAimAt(new Vector3(5, 5, 0), turnedBy(90), new Vector3(-45, 5, 0));
    expect(aim.yaw).toBeCloseTo(0);
    expect(aim.distance).toBeCloseTo(50);
  });

  it("looks to the other side of the target by the target's offset", () => {
    // The turret stages: shots go 5 m under the player's ship, the guns look 5 m over it.
    const aim = gunAimAt(origin, undefined, new Vector3(0, 5, 0), new Vector3(0, 0, -5));
    expect(aim.pitch).toBeCloseTo(45);
    expect(aim.yaw).toBeCloseTo(0);
    expect(aim.distance).toBeCloseTo(Math.hypot(5, 5));
  });

  it('turns the offset the opposite way to the mount', () => {
    // Mount a quarter turn left: an offset of +X becomes -Y in the world.
    const aim = gunAimAt(origin, turnedBy(90), new Vector3(-10, 0, 0), new Vector3(10, 0, 0));
    // Seen from the mount: 10 ahead, and 10 of +Y in the world, which lies to its right.
    expect(aim.yaw).toBeCloseTo(-45);
    expect(aim.distance).toBeCloseTo(Math.hypot(10, 10));
  });

  it('sees a target behind the mount as a half turn', () => {
    expect(Math.abs(gunAimAt(origin, undefined, new Vector3(0, -20, 0)).yaw)).toBeCloseTo(180);
  });
});

describe('isWithinSpread', () => {
  const at = (yaw: number, pitch: number) => ({ yaw, pitch, distance: 1 });

  it('allows a target inside both limits, edges included', () => {
    expect(isWithinSpread(at(0, 0), 70, 70)).toBe(true);
    expect(isWithinSpread(at(-70, 70), 70, 70)).toBe(true);
  });

  it('refuses a target outside either limit', () => {
    expect(isWithinSpread(at(71, 0), 70, 70)).toBe(false);
    expect(isWithinSpread(at(0, -71), 70, 70)).toBe(false);
  });

  it('takes a limit of 0 as dead ahead only, and -1 as never', () => {
    expect(isWithinSpread(at(0, 0), 0, 0)).toBe(true);
    expect(isWithinSpread(at(1, 0), 0, 0)).toBe(false);
    expect(isWithinSpread(at(0, 0), -1, 45)).toBe(false);
  });
});

describe('gunTurn', () => {
  const facing = (target: Vector3, h: number, v: number) =>
    new Vector3(0, 1, 0).applyQuaternion(gunTurn(gunAimAt(origin, undefined, target), h, v, new Quaternion()));

  it('points the gun straight at a target inside the limits', () => {
    const target = new Vector3(-12, 30, 9);
    const forward = facing(target, 70, 70);
    const wanted = target.clone().normalize();
    expect(forward.distanceTo(wanted)).toBeLessThan(1e-6);
  });

  it('stops at the limit for a target outside it', () => {
    const forward = facing(new Vector3(-10, 0, 0), 30, 30);
    expect(MathUtils.radToDeg(Math.atan2(-forward.x, forward.y))).toBeCloseTo(30);
  });
});
