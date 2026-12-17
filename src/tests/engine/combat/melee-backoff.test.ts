/**
 * Melee backoff / walk-line clear / hasWalkLineClear clip (physical-attack action).
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import { Vector3 } from "@math";

jest.mock('@engine/pathfinding/walk-line-clear', () => ({
  WalkLineHitCode: { Fail: 0, Ok: 1, NonWalk: -1, DetailedBlock: -2, Creature: -3 },
  hasWalkLineClear: jest.fn(() => ({
    ok: true,
    code: 1,
    clearPoint: new Vector3(),
    clearT: 1,
  })),
}));

jest.mock('@engine/combat/CombatRound', () => ({
  CombatRound: { ROUND_LENGTH: 3000 },
}));

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { PartyManager: { party: [] as any[] } },
}));

jest.mock('@engine/actions/Action', () => ({
  Action: class {},
}));

import { ActionPhysicalAttacks } from '@engine/actions/ActionPhysicalAttacks';
import { hasWalkLineClear } from '@engine/pathfinding/walk-line-clear';

describe('getMeleeBackoffIdeal', () => {
  it('places the ideal on the attacker side of the target at DesiredAttackRange', () => {
    const attacker = { position: new Vector3(0, 0, 0) } as any;
    const target = { position: new Vector3(10, 0, 0) } as any;
    const ideal = ActionPhysicalAttacks.getMeleeBackoffIdeal(attacker, target, 2);
    // target − towardTarget*desired = (10,0) − (1,0)*2 = (8,0)
    expect(ideal.x).toBeCloseTo(8, 5);
    expect(ideal.y).toBeCloseTo(0, 5);
  });

  it('keeps the attacker on their side when already beyond desired', () => {
    const attacker = { position: new Vector3(0, 0, 0) } as any;
    const target = { position: new Vector3(3, 0, 0) } as any;
    const ideal = ActionPhysicalAttacks.getMeleeBackoffIdeal(attacker, target, 2);
    expect(ideal.x).toBeCloseTo(1, 5);
  });
});

describe('resolveMeleeBackoff', () => {
  const attacker = {
    position: new Vector3(0, 0, 0),
    id: 1,
    area: undefined,
  } as any;
  const target = {
    position: new Vector3(10, 0, 0),
    id: 2,
  } as any;

  it('returns the ideal when no area is available', () => {
    const r = ActionPhysicalAttacks.resolveMeleeBackoff(attacker, target, 2);
    expect(r.clear).toBe(true);
    expect(r.position.x).toBeCloseTo(8, 5);
    expect(r.clippedDesired).toBe(2);
  });

  it('uses the walk-hit clear point when walk-line clear / hasWalkLineClear is blocked', () => {
    const clearPoint = new Vector3(6, 0, 0);
    (hasWalkLineClear as jest.Mock).mockReturnValueOnce({
      ok: false,
      code: -1,
      clearPoint,
      clearT: 0.5,
    });
    attacker.area = {
      getNearestWalkablePoint: (p: Vector3) => p.clone(),
    };
    const r = ActionPhysicalAttacks.resolveMeleeBackoff(attacker, target, 2);
    expect(r.clear).toBe(false);
    expect(r.position.x).toBeCloseTo(6, 5);
    expect(r.clippedDesired).toBeCloseTo(4, 5);
    attacker.area = undefined;
  });
});

describe('resolveMeleeTooCloseHysteresis', () => {
  const desired = 2.1;
  const desiredSq = desired * desired;

  it('enters tooClose only below desired²−0.2', () => {
    const justInside = ActionPhysicalAttacks.resolveMeleeTooCloseHysteresis(desiredSq - 0.1, desiredSq, false);
    expect(justInside.tooClose).toBe(false);
    expect(justInside.active).toBe(false);

    const deep = ActionPhysicalAttacks.resolveMeleeTooCloseHysteresis(desiredSq - 0.25, desiredSq, false);
    expect(deep.tooClose).toBe(true);
    expect(deep.active).toBe(true);
  });

  it('stays active until dist² ≥ desired² (no immediate re-queue at Desired)', () => {
    let latch = ActionPhysicalAttacks.resolveMeleeTooCloseHysteresis(desiredSq - 0.25, desiredSq, false);
    expect(latch.active).toBe(true);

    // At Desired−ε still tooClose while latched
    latch = ActionPhysicalAttacks.resolveMeleeTooCloseHysteresis(desiredSq - 0.05, desiredSq, true);
    expect(latch.tooClose).toBe(true);
    expect(latch.active).toBe(true);

    // At/above Desired — leave backoff
    latch = ActionPhysicalAttacks.resolveMeleeTooCloseHysteresis(desiredSq, desiredSq, true);
    expect(latch.tooClose).toBe(false);
    expect(latch.active).toBe(false);
  });
});

describe('resolveMeleeTooClose', () => {
  const target = { position: new Vector3(0, 0, 0), id: 2 } as any;
  const desired = 3;

  it('is not too close outside desired²−0.2 and does not look for a back-off point', () => {
    const attacker = { position: new Vector3(2.99, 0, 0), id: 1, area: undefined } as any;
    const r = ActionPhysicalAttacks.resolveMeleeTooClose(attacker, target, 2.99 * 2.99, desired);
    expect(r.tooClose).toBe(false);
    expect(r.backoff).toBeUndefined();
  });

  it('backs off when the walk to the back-off point is clear', () => {
    const attacker = { position: new Vector3(2, 0, 0), id: 1, area: { getNearestWalkablePoint: (p: Vector3) => p.clone() } } as any;
    const r = ActionPhysicalAttacks.resolveMeleeTooClose(attacker, target, 4, desired);
    expect(r.tooClose).toBe(true);
    expect(r.backoff?.position.x).toBeCloseTo(3, 5);
  });

  it('attacks from where it stands when a wall right behind blocks the back-off', () => {
    // Retail shrinks the desired range to the blocked point's distance and
    // re-tests; a zero-length back-off is in range, not a step every frame.
    (hasWalkLineClear as jest.Mock).mockReturnValueOnce({
      ok: false,
      code: -1,
      clearPoint: new Vector3(2.5, 0, 0),
      clearT: 0,
    });
    const attacker = { position: new Vector3(2.5, 0, 0), id: 1, area: { getNearestWalkablePoint: (p: Vector3) => p.clone() } } as any;
    const r = ActionPhysicalAttacks.resolveMeleeTooClose(attacker, target, 2.5 * 2.5, desired);
    expect(r.backoff?.clippedDesired).toBeCloseTo(2.5, 5);
    expect(r.tooClose).toBe(false);
  });

  it('still backs off part of the way when some room is left behind', () => {
    (hasWalkLineClear as jest.Mock).mockReturnValueOnce({
      ok: false,
      code: -1,
      clearPoint: new Vector3(2.8, 0, 0),
      clearT: 0.5,
    });
    const attacker = { position: new Vector3(2, 0, 0), id: 1, area: { getNearestWalkablePoint: (p: Vector3) => p.clone() } } as any;
    const r = ActionPhysicalAttacks.resolveMeleeTooClose(attacker, target, 4, desired);
    expect(r.tooClose).toBe(true);
    expect(r.backoff?.position.x).toBeCloseTo(2.8, 5);
  });
});
