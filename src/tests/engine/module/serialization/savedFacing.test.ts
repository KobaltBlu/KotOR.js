/**
 * Saves store the direction a creature or an area effect faces, so it faces
 * the same way after a load.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { PartyManager: { ControlledNPC: -1 } },
}));

import { directionFromYaw, yawToward } from '@engine/movement/facing';
import { jumpFacingFromOrientation } from '@engine/movement/jumpDestination';

describe('saved facing', () => {
  it.each([0, 0.5, 1.5707963, -2.4, 3.1])('reads back the yaw it stored (%s)', (yaw) => {
    const direction = directionFromYaw(yaw);
    expect(jumpFacingFromOrientation(direction.x, direction.y)).toBeCloseTo(yaw, 5);
    expect(Math.hypot(direction.x, direction.y)).toBeCloseTo(1, 6);
  });

  it('points at what the creature faces', () => {
    const direction = directionFromYaw(yawToward(0, 0, 3, 4));
    expect(direction.x).toBeCloseTo(0.6, 6);
    expect(direction.y).toBeCloseTo(0.8, 6);
  });
});
