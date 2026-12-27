/**
 * Walking covers less ground on a slope; keyboard steering doesn't slow down.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Vector3 } from '@math';

let slope = 0;

jest.mock('@engine/runtime/GameState', () => ({ GameState: { PartyManager: { party: [] as unknown[] } } }));
jest.mock('@engine/movement/collideAndSlide', () => ({
  solveCollideAndSlide: (origin: Vector3, desired: Vector3) => ({
    position: origin.clone().add(desired), moved: Math.hypot(desired.x, desired.y), unobstructed: true,
  }),
}));
jest.mock('@engine/combat/attackRange', () => ({ getPathPersonalSpace: () => 0.35, getCreaturePersonalSpace: () => 0.4 }));
jest.mock('@engine/pathfinding/friendlyNudge', () => ({ nudgeFriendlyCreatures: () => true }));
jest.mock('@engine/movement/areaMovementQueries', () => ({
  queryDoorCrossing: (): any => undefined,
  testCreatureMovement: () => ({ clear: true }),
  findGround: (): any => undefined,
  findWalkableAttachmentAt: (_area: unknown, at: Vector3) => ({ z: at.x * slope }),
}));

import { resolveDriveStep } from '@engine/movement/drivePolicy';

function walk(slowOnSlopes: boolean){
  const creature: any = {
    area: { creatures: [], walkEdges: [], doors: [] }, position: new Vector3(0, 0, 0),
    movementSpeed: 1, locomotionScale: 1, getWalkSpeed: () => 2, getRunSpeed: () => 5,
  };
  return resolveDriveStep(creature, new Vector3(30, 0, 0), false, 0.1, undefined, false, slowOnSlopes);
}

describe('walking on a slope', () => {
  beforeEach(() => { slope = 0; });

  it('goes at full speed on level ground', () => {
    expect(walk(true).actualDistance).toBeCloseTo(0.2, 6);
  });

  it.each([1, -1])('measures the step along the ground, uphill and down (%d)', (steepness) => {
    slope = steepness;
    const step = walk(true);
    expect(step.actualDistance).toBeCloseTo(0.2 / Math.SQRT2, 6);
    expect(step.finalPosition.z).toBeCloseTo(steepness * 0.2 / Math.SQRT2, 6);
    expect(walk(false).actualDistance).toBeCloseTo(0.2, 6);
  });
});
