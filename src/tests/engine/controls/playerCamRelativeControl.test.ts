/**
 * @jest-environment node
 */
import { afterEach, describe, expect, test, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    turboEnabled: false,
  },
}));

import {
  PLAYER_ANIM_SPEED_CUTOFF,
  PLAYER_TURBO_MAX_SPEED,
  PLAYER_VEL_STOP,
  createPlayerCamRelativeState,
  driveAnimPlaybackRate,
  isDriveAnimRunning,
  playerDesiredFacingRad,
  playerIntegrateRk4,
  playerKillReleasedAxisVelocity,
  playerSetSWAnimationSpeedMag,
  playerStepAlongFacing,
  resolvePlayerDriveLimits,
  stickDesired,
} from '@engine/controls/playerCamRelativeControl';
import { GameState } from '@engine/runtime/GameState';

describe('playerKillReleasedAxisVelocity', () => {
  test('full release leaves velocity for drag coast', () => {
    const state = createPlayerCamRelativeState();
    state.velX = 3;
    state.velY = 4;
    playerKillReleasedAxisVelocity(state, 0, 0);
    expect(state.velX).toBe(3);
    expect(state.velY).toBe(4);
  });

  test('partial release clears only the released stick axis', () => {
    const state = createPlayerCamRelativeState();
    state.velX = -2; // to the right
    state.velY = 4; // forward
    // Hold forward, release right → kill right axis only
    playerKillReleasedAxisVelocity(state, 1, 0);
    expect([state.velX, state.velY]).toEqual([0, 4]);

    state.velX = -2;
    state.velY = 4;
    // Hold right, release forward → kill forward axis only
    playerKillReleasedAxisVelocity(state, 0, 1);
    expect([state.velX, state.velY]).toEqual([-2, 0]);
  });
});

describe('playerIntegrateRk4 coast to rest', () => {
  test('full release coasts then hard-stops under PLAYER_VEL_STOP', () => {
    const state = createPlayerCamRelativeState();
    state.velX = 5;
    state.velY = 0;
    state.prevDesiredX = 1;
    state.prevDesiredY = 0;

    const start = Math.hypot(state.velX, state.velY);
    // Simulate released stick: desired 0, kill does nothing on full release
    playerKillReleasedAxisVelocity(state, 0, 0);
    expect(Math.hypot(state.velX, state.velY)).toBe(start);

    let lastSpeed = start;
    let stopped = false;
    for(let i = 0; i < 120; i++){
      const step = playerIntegrateRk4(state, 0, 0, 25, 6, 1 / 30);
      expect(step.speed).toBeLessThanOrEqual(lastSpeed + 1e-6);
      lastSpeed = step.speed;
      if(step.speed === 0){
        stopped = true;
        expect(Math.abs(state.velX)).toBeLessThan(PLAYER_VEL_STOP);
        expect(Math.abs(state.velY)).toBeLessThan(PLAYER_VEL_STOP);
        break;
      }
    }
    expect(stopped).toBe(true);
    expect(lastSpeed).toBe(0);
  });
});

describe('the held stick', () => {
  test('points left and forward, evened out on a diagonal and halved while walking', () => {
    expect(stickDesired(1, 0, false).y).toBe(1);
    expect(stickDesired(1, 0, true).y).toBe(0.5);
    const diagonal = stickDesired(1, 1, false);
    expect(diagonal.x).toBeCloseTo(-Math.SQRT1_2, 5);
    expect(diagonal.y).toBeCloseTo(Math.SQRT1_2, 5);
  });

  test('keeps full speed on a diagonal once it is reached', () => {
    const state = createPlayerCamRelativeState();
    const stick = stickDesired(1, 1, false);
    let speed = 0;
    for(let i = 0; i < 120; i++) speed = playerIntegrateRk4(state, stick.x, stick.y, 25, 6, 1 / 30).speed;
    expect(speed).toBeCloseTo(6, 2);
  });
});

describe('top speed', () => {
  afterEach(() => { (GameState as any).turboEnabled = false; });

  test('is the walking speed in stealth and the turbo speed with the cheat, in stealth or not', () => {
    expect(resolvePlayerDriveLimits(true, 25, 5.4, 1.6)).toEqual({ driveAccl: 15, maxSpeed: 1.6 });
    expect(resolvePlayerDriveLimits(false, 25, 5.4, 1.6)).toEqual({ driveAccl: 25, maxSpeed: 5.4 });
    (GameState as any).turboEnabled = true;
    expect(resolvePlayerDriveLimits(true, 25, 5.4, 1.6)).toEqual({ driveAccl: 15, maxSpeed: PLAYER_TURBO_MAX_SPEED });
    expect(resolvePlayerDriveLimits(false, 25, 5.4, 1.6)).toEqual({ driveAccl: 25, maxSpeed: PLAYER_TURBO_MAX_SPEED });
  });
});

describe('playerSetSWAnimationSpeedMag', () => {
  test('zeros when |v| <= 1 or non-finite', () => {
    expect(playerSetSWAnimationSpeedMag(0)).toBe(0);
    expect(playerSetSWAnimationSpeedMag(PLAYER_ANIM_SPEED_CUTOFF)).toBe(0);
    expect(playerSetSWAnimationSpeedMag(0.5)).toBe(0);
    expect(playerSetSWAnimationSpeedMag(Number.NaN)).toBe(0);
    expect(playerSetSWAnimationSpeedMag(Number.POSITIVE_INFINITY)).toBe(0);
  });

  test('passes through magnitudes above cutoff', () => {
    expect(playerSetSWAnimationSpeedMag(1.01)).toBeCloseTo(1.01);
    expect(playerSetSWAnimationSpeedMag(5.4)).toBeCloseTo(5.4);
  });
});

describe('release anim speed bands (DriveAnimationUpdate)', () => {
  test('run above 0.6*Vmax, walk between cutoff and run gate, idle at |v|<=1', () => {
    const vmax = 6;
    // Running band
    expect(playerSetSWAnimationSpeedMag(5)).toBe(5);
    expect(isDriveAnimRunning(5, vmax)).toBe(true);
    // Walk band while coasting (below run gate, above anim cutoff)
    expect(playerSetSWAnimationSpeedMag(2)).toBe(2);
    expect(isDriveAnimRunning(2, vmax)).toBe(false);
    // Idle cutover while RK4 may still coast to 0.25
    expect(playerSetSWAnimationSpeedMag(1)).toBe(0);
    expect(playerSetSWAnimationSpeedMag(0.5)).toBe(0);
  });
});

describe('driveAnimPlaybackRate', () => {
  test('rate = speed / (animDist / animLenSec)', () => {
    // speed 3.6, dist 5.4, len 1s → 3.6 / 5.4 = 0.666...
    expect(driveAnimPlaybackRate(3.6, 5.4, 1)).toBeCloseTo(3.6 / 5.4);
    expect(driveAnimPlaybackRate(2, 2, 1)).toBeCloseTo(1);
    expect(driveAnimPlaybackRate(1, 0, 1)).toBe(1);
    expect(driveAnimPlaybackRate(1, 2, 0)).toBe(1);
  });
});

describe('isDriveAnimRunning', () => {
  test('run when speed > DriveMaxSpeed * 0.6', () => {
    expect(isDriveAnimRunning(3.7, 6)).toBe(true);
    expect(isDriveAnimRunning(3.5, 6)).toBe(false);
    expect(isDriveAnimRunning(3, 6)).toBe(false);
  });
});

describe('playerStepAlongFacing', () => {
  test('facing 0, mag 1 → (cos(π/2), sin(π/2))', () => {
    const step = playerStepAlongFacing(1, 0);
    expect(step.dx).toBeCloseTo(Math.cos(Math.PI / 2), 5);
    expect(step.dy).toBeCloseTo(Math.sin(Math.PI / 2), 5);
  });

  test('preserves magnitude along facing, not along velocity', () => {
    const facing = Math.PI / 4;
    const mag = 2.5;
    const step = playerStepAlongFacing(mag, facing);
    expect(Math.hypot(step.dx, step.dy)).toBeCloseTo(mag, 5);
    expect(step.dx).toBeCloseTo(Math.cos(facing + Math.PI / 2) * mag, 5);
    expect(step.dy).toBeCloseTo(Math.sin(facing + Math.PI / 2) * mag, 5);
  });

  test('zero mag yields zero step', () => {
    expect(playerStepAlongFacing(0, 1.2)).toEqual({ dx: 0, dy: 0 });
  });
});

describe('playerDesiredFacingRad', () => {
  test('matches atan2(desired) − π/2', () => {
    expect(playerDesiredFacingRad(1, 0)).toBeCloseTo(-Math.PI / 2, 5);
    expect(playerDesiredFacingRad(0, 1)).toBeCloseTo(0, 5);
    expect(playerDesiredFacingRad(-1, 0)).toBeCloseTo(Math.PI / 2, 5);
  });

  test('turn target follows stick desired, not velocity', () => {
    // Stick wants +X; residual velocity still points +Y — facing target is stick.
    const stickDesired = { x: 1, y: 0 };
    const velocity = { x: 0, y: 4 };
    const fromStick = playerDesiredFacingRad(stickDesired.x, stickDesired.y);
    const fromVel = playerDesiredFacingRad(velocity.x, velocity.y);
    expect(fromStick).toBeCloseTo(-Math.PI / 2, 5);
    expect(fromVel).toBeCloseTo(0, 5);
    expect(fromStick).not.toBeCloseTo(fromVel, 5);
  });
});
