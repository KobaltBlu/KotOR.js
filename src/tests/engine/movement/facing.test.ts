/**
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import {
  CREATURE_TURN_MIN_SCALE,
  CREATURE_TURN_RATE,
  creatureTurnStep,
  turnStepDirection,
  yawWithinHeadReach,
  degreesFromYaw,
  wrapRadians,
  yawFromDegrees,
  yawToward,
} from '@engine/movement/facing';

/** Forward vector for a model yaw. */
const forward = (yaw: number) => ({ x: -Math.sin(yaw), y: Math.cos(yaw) });

describe('yawToward', () => {
  it.each([
    ['east', 1, 0],
    ['north', 0, 1],
    ['west', -1, 0],
    ['south', 0, -1],
    ['north-east', 1, 1],
  ])('points the creature %s', (_name, dx, dy) => {
    const f = forward(yawToward(5, 5, 5 + dx, 5 + dy));
    const len = Math.hypot(dx, dy);
    expect(f.x).toBeCloseTo(dx / len, 6);
    expect(f.y).toBeCloseTo(dy / len, 6);
  });
});

describe('script degrees', () => {
  it.each([
    [0, 1, 0],
    [90, 0, 1],
    [180, -1, 0],
    [270, 0, -1],
  ])('%d degrees faces (%d, %d)', (degrees, x, y) => {
    const f = forward(yawFromDegrees(degrees));
    expect(f.x).toBeCloseTo(x, 6);
    expect(f.y).toBeCloseTo(y, 6);
  });

  it('round-trips into [0, 360)', () => {
    for(const degrees of [0, 45, 90, 179.5, 180, 270, 359]){
      expect(degreesFromYaw(yawFromDegrees(degrees))).toBeCloseTo(degrees, 4);
    }
    expect(degreesFromYaw(yawFromDegrees(-90))).toBeCloseTo(270, 4);
    expect(degreesFromYaw(yawFromDegrees(450))).toBeCloseTo(90, 4);
  });

  it('wraps radians into [-pi, pi)', () => {
    expect(wrapRadians(3 * Math.PI)).toBeCloseTo(-Math.PI, 6);
    expect(wrapRadians(-Math.PI / 2)).toBeCloseTo(-Math.PI / 2, 6);
  });
});

describe('turnStepDirection', () => {
  it('steps left for a counter-clockwise turn and right for a clockwise one', () => {
    expect(turnStepDirection(Math.PI / 2)).toBe(1);
    expect(turnStepDirection(-Math.PI / 2)).toBe(-1);
  });

  it('pivots without a step within 15 degrees', () => {
    expect(turnStepDirection(14 * Math.PI / 180)).toBe(0);
    expect(turnStepDirection(-14 * Math.PI / 180)).toBe(0);
    expect(turnStepDirection(16 * Math.PI / 180)).toBe(1);
  });
});

describe('creatureTurnStep', () => {
  it('turns at the full rate for large turns', () => {
    expect(creatureTurnStep(Math.PI / 2, 1)).toBeCloseTo(CREATURE_TURN_RATE, 6);
    expect(creatureTurnStep(-Math.PI, 0.5)).toBeCloseTo(CREATURE_TURN_RATE * 0.5, 6);
  });

  it('eases to the minimum rate near the target', () => {
    expect(creatureTurnStep(0.01, 1)).toBeCloseTo(CREATURE_TURN_RATE * CREATURE_TURN_MIN_SCALE, 6);
  });

  it('takes several frames to turn around, so it never snaps', () => {
    let remaining = Math.PI;
    let frames = 0;
    const delta = 1 / 60;
    while(remaining > 0 && frames < 1000){
      const step = creatureTurnStep(remaining, delta);
      remaining = step >= remaining ? 0 : remaining - step;
      frames++;
    }
    // About 0.8 s at 60 fps for a half turn.
    expect(frames).toBeGreaterThan(40);
    expect(frames).toBeLessThan(60);
  });
});

describe('yawWithinHeadReach', () => {
  const deg = Math.PI / 180;

  it('leaves the body alone while the head can reach', () => {
    expect(yawWithinHeadReach(1, 1 + 29 * deg, 30 * deg)).toBe(1);
  });

  it('turns the body only by what the head cannot reach, either way round', () => {
    expect(yawWithinHeadReach(0, 90 * deg, 30 * deg)).toBeCloseTo(59 * deg, 6);
    expect(yawWithinHeadReach(0, -90 * deg, 30 * deg)).toBeCloseTo(-59 * deg, 6);
    expect(yawWithinHeadReach(170 * deg, -100 * deg, 30 * deg)).toBeCloseTo(-131 * deg, 6);
  });
});
