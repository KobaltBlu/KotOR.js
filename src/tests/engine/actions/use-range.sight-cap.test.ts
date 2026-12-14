/**
 * The use-range sight line has no length limit; only the flat distance is
 * compared against the range. A waypoint placed well below the floor (the
 * Enclave escort waypoints on Dantooine sit 5m under the walkway) is in range
 * once the walker stands over it, so the sight check must not cap it by its
 * 3D length, or the walker re-queues the same move forever.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import { Vector3 } from '@math';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/combat/attack-range', () => ({
  getCreaturePersonalSpace: () => 0.5,
  getPathPersonalSpace: () => 0.5,
}));
jest.mock('@engine/combat/nearest-action-point', () => ({ getNearestActionPoint: () => new Vector3() }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: () => false }));
jest.mock('@engine/module/guards/isDoor', () => ({ isDoor: () => false }));
jest.mock('@engine/module/guards/isPlaceable', () => ({ isPlaceable: () => false }));
jest.mock('@engine/module/guards/isTrigger', () => ({ isTrigger: () => false }));

import { isInUseRange } from '@engine/actions/use-range';

function setup(targetZ: number){
  const area = { id: 1 };
  const caps: number[] = [];
  const owner = {
    area,
    position: new Vector3(159.76, 76.91, 12.63),
    // stands in for the real check: fails when the line is longer than the cap
    hasLineOfSight: (_t: unknown, max: number, opts: { toPosition: Vector3 }) => {
      caps.push(max);
      return owner.position.distanceTo(opts.toPosition) <= max;
    },
  } as any;
  const waypoint = { id: 1195, area, position: new Vector3(159.3, 76.94, targetZ) } as any;
  return { owner, waypoint, caps };
}

describe('isInUseRange sight line', () => {
  it('a waypoint 5m below the floor is in range when the walker is over it', () => {
    const { owner, waypoint } = setup(7.63);
    expect(isInUseRange(owner, waypoint, 0.5)).toBe(true);
  });

  it('the cap still covers a level waypoint', () => {
    const { owner, waypoint, caps } = setup(12.63);
    expect(isInUseRange(owner, waypoint, 0.5)).toBe(true);
    expect(caps[0]).toBeGreaterThanOrEqual(2);
  });

  it('a waypoint far away on the flat is still out of range', () => {
    const { owner, waypoint } = setup(7.63);
    waypoint.position.x += 10;
    expect(isInUseRange(owner, waypoint, 0.5)).toBe(false);
  });
});
