/**
 * A creature that sets off is at full speed after half a second.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { walkSpeedFactorRamp } from '@engine/pathfinding/locomotion';

const after = (seconds: number, target = 1) => {
  let factor = 0;
  for(let i = 0; i < seconds * 100; i++) factor = walkSpeedFactorRamp(factor, target, 0.01);
  return factor;
};

describe('walk speed ramp', () => {
  it('takes half a second', () => {
    expect(walkSpeedFactorRamp(0.2, 1, 0.25)).toBeCloseTo(0.7, 5);
    expect(after(0.4)).toBeLessThan(1);
    expect(after(0.5)).toBe(1);
  });

  it('never goes over what the approach allows, nor under a tenth', () => {
    expect(after(1, 0.4)).toBe(0.4);
    expect(walkSpeedFactorRamp(0, 1, 0)).toBe(0.1);
  });
});
