/**
 * A companion added on the party selection screen appears beside the leader,
 * not at the area's entry point.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { Vector3 } from '@math';
import { computeJoinPosition, type JoinPlacementDeps } from '@engine/managers/party-join-placement';

const leader = new Vector3(100, 60, 2);

function deps(over: Partial<JoinPlacementDeps> = {}): JoinPlacementDeps {
  return {
    followGoal: () => false,
    findOpen: () => false,
    lineClear: () => true,
    ...over,
  };
}

describe('party selection join placement', () => {
  it('uses the formation slot around the leader while there is no trail', () => {
    const out = computeJoinPosition(leader, 0, { x: 1.5, y: -1 }, 1, deps(), new Vector3());
    expect(out.x).toBeCloseTo(101.5);
    expect(out.y).toBeCloseTo(59);
    expect(out.z).toBeCloseTo(2);
  });

  it('turns the formation slot with the leader', () => {
    const out = computeJoinPosition(leader, Math.PI / 2, { x: 1.5, y: 0 }, 2, deps(), new Vector3());
    expect(out.x).toBeCloseTo(100);
    expect(out.y).toBeCloseTo(61.5);
  });

  it('prefers the leader follow trail for that slot', () => {
    const asked: number[] = [];
    const out = computeJoinPosition(leader, 0, { x: 1.5, y: 0 }, 2, deps({
      followGoal: (i, o) => { asked.push(i); o.set(97, 58, 2); return true; },
    }), new Vector3());
    expect(asked).toEqual([2]);
    expect([out.x, out.y]).toEqual([97, 58]);
  });

  it('moves onto open ground near the chosen spot', () => {
    const out = computeJoinPosition(leader, 0, { x: 1.5, y: 0 }, 1, deps({
      findOpen: (c, o) => { o.set(c.x + 0.5, c.y, c.z); return true; },
    }), new Vector3());
    expect([out.x, out.y]).toEqual([102, 60]);
  });

  it('falls back to beside the leader when the spot has no walk line to them', () => {
    const out = computeJoinPosition(leader, 0, { x: 1.5, y: 0 }, 1, deps({
      lineClear: () => false,
      findOpen: (c, o) => { o.set(c.x, c.y + 0.75, c.z); return true; },
    }), new Vector3());
    expect([out.x, out.y]).toEqual([100, 60.75]);
  });

  it('never lands at a far entry point', () => {
    const out = computeJoinPosition(leader, 0, { x: -1.5, y: -1.5 }, 1, deps(), new Vector3());
    expect(Math.hypot(out.x - leader.x, out.y - leader.y)).toBeLessThan(3);
  });
});
