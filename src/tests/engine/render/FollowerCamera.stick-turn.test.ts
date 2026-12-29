/**
 * The right stick turns the chase camera through the keyboard turn ramp:
 * up to Keyboard Camera DPS, scaled by how far the stick is pushed.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { MathUtils } from '@math';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/managers/ResolutionManager', () => ({ ResolutionManager: { getViewportWidth: () => 1280, getViewportHeight: () => 720 } }));
jest.mock('@engine/controls/Mouse', () => ({ Mouse: {} }));

import { FollowerCamera } from '@engine/render/FollowerCamera';

const DT = 1 / 60;

/** Hold the stick at `x` for `seconds`, one frame at a time; returns the yaw turned, in degrees. */
function holdStick(x: number, seconds: number){
  let turned = 0;
  for(let t = 0; t < seconds; t += DT){
    const before = FollowerCamera.facing;
    FollowerCamera.turnWithStick(x);
    FollowerCamera.applyTurnRamp(DT);
    FollowerCamera.turning = false;
    let step = FollowerCamera.facing - before;
    if(step > Math.PI) step -= Math.PI * 2;
    if(step < -Math.PI) step += Math.PI * 2;
    turned += step;
  }
  return MathUtils.radToDeg(turned);
}

describe('right stick camera turn', () => {
  beforeEach(() => {
    FollowerCamera.facing = 0;
    FollowerCamera.speed = 0;
    FollowerCamera.dir = 0;
    FollowerCamera.turning = false;
    FollowerCamera.maxSpeed = MathUtils.degToRad(FollowerCamera.DEFAULT_KEYBOARD_DPS);
  });

  it('reaches the keyboard turn rate, well past the 60°/s free-look speed', () => {
    // Settle at full speed, then measure one second.
    holdStick(1, 1);
    const perSecond = Math.abs(holdStick(1, 1));
    expect(perSecond).toBeGreaterThan(150);
    expect(perSecond).toBeLessThanOrEqual(FollowerCamera.DEFAULT_KEYBOARD_DPS + 1);
  });

  it('turns left for a stick pushed right, as the camera orbits the player', () => {
    expect(holdStick(1, 0.5)).toBeLessThan(0);
    FollowerCamera.speed = 0;
    expect(holdStick(-1, 0.5)).toBeGreaterThan(0);
  });

  it('turns slower for a stick pushed part way', () => {
    holdStick(1, 1);
    const full = Math.abs(holdStick(1, 1));
    FollowerCamera.speed = 0;
    holdStick(0.4, 1);
    const part = Math.abs(holdStick(0.4, 1));
    expect(part).toBeCloseTo(full * 0.4, 0);
  });

  it('nears full speed along a curve and fades out the same way', () => {
    // Speed after t seconds: DPS * (1 - e^(-t * acceleration / DPS)).
    const dps = FollowerCamera.DEFAULT_KEYBOARD_DPS;
    const after = (rate: number, seconds: number) => Math.exp(-seconds * rate / dps);
    for(let i = 0; i < 12; i++){ holdStick(-1, DT / 2); }
    const reached = dps * (1 - after(FollowerCamera.DEFAULT_KEYBOARD_ACCEL, 12 * DT));
    expect(MathUtils.radToDeg(FollowerCamera.speed)).toBeCloseTo(reached, 3);
    for(let i = 0; i < 6; i++){ holdStick(0, DT / 2); }
    expect(MathUtils.radToDeg(FollowerCamera.speed)).toBeCloseTo(reached * after(FollowerCamera.DEFAULT_KEYBOARD_DECEL, 6 * DT), 3);
  });

  it('ignores a centred stick', () => {
    FollowerCamera.turnWithStick(0);
    expect(FollowerCamera.turning).toBe(false);
  });
});
