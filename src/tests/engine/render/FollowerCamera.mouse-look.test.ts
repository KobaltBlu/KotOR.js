/**
 * Mouse look: a frame's movement over 100, held to one, times the sensitivity.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { MathUtils } from '@math';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/managers/ResolutionManager', () => ({ ResolutionManager: { getViewportWidth: () => 1280, getViewportHeight: () => 720 } }));
jest.mock('@engine/controls/Mouse', () => ({ Mouse: { getSensitivityDegrees: () => 29.8 } }));

import { FollowerCamera } from '@engine/render/FollowerCamera';

const turned = (dx: number, norm?: number) => {
  FollowerCamera.facing = 0;
  FollowerCamera.applyMouseLookDelta(dx, 0, undefined, norm);
  const degrees = MathUtils.radToDeg(FollowerCamera.facing);
  return degrees > 180 ? degrees - 360 : degrees;
};

describe('mouse look', () => {
  beforeEach(() => { FollowerCamera.facing = 0; });

  it('turns a tenth of the sensitivity for ten pixels', () => expect(turned(10)).toBeCloseTo(-2.98));
  it('reaches the full step at 100 pixels in a frame', () => {
    expect(turned(50)).toBeCloseTo(-14.9);
    expect(turned(100)).toBeCloseTo(-29.8);
    expect(turned(400)).toBeCloseTo(-29.8);
  });
  it('keeps the shorter travel of a finger', () => expect(turned(10, 25)).toBeCloseTo(-11.92));
});
