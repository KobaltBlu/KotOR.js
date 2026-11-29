/**
 * Spell projectile motion path samples.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { Vector3 } from "@math";

import {
  planGrenadeFlight,
  sampleGrenadeFlight,
  sampleSpellProjectilePosition,
  spellProjectileBezierMid,
  spellProjectileFacesFlight,
} from '@engine/combat/spell-projectile-motion';
import { ProjectilePath } from '@core/enums/combat/ProjectilePath';
import { SPELL_PROJECTILE_PATH6_EXTRA_MS } from '@engine/combat/spell-projectile-time';
import { resolveDroidUtilityGateMs } from '@engine/combat/item-cast-timing';

describe('sampleSpellProjectilePosition', () => {
  const origin = new Vector3(0, 0, 0);
  const dest = new Vector3(10, 0, 0);

  it('homing lerps linearly', () => {
    const out = sampleSpellProjectilePosition(
      ProjectilePath.HOMING, origin, dest, 0.5, new Vector3()
    );
    expect(out.x).toBeCloseTo(5, 5);
    expect(out.z).toBeCloseTo(0, 5);
  });

  it('path 6 spends the last 2500ms in a collapsing spiral near dest', () => {
    const totalMs = 1000 + SPELL_PROJECTILE_PATH6_EXTRA_MS;
    const hangStart = 1000 / totalMs;
    const inHang = sampleSpellProjectilePosition(
      ProjectilePath.SPIRAL, origin, dest, hangStart + 0.001, new Vector3(),
      { totalMs, spiralSign: 1 }
    );
    // Just into hang — near dest with lateral spiral offset (~2)
    expect(inHang.distanceTo(dest)).toBeGreaterThan(0.5);
    expect(inHang.distanceTo(dest)).toBeLessThan(3);

    const atEnd = sampleSpellProjectilePosition(
      ProjectilePath.SPIRAL, origin, dest, 1, new Vector3(),
      { totalMs, spiralSign: 1 }
    );
    expect(atEnd.distanceTo(dest)).toBeLessThan(0.2);
  });

  it('path 11 grenade with no ground probe flies one gravity arc to dest', () => {
    const totalMs = 1000;
    const mid = sampleSpellProjectilePosition(
      ProjectilePath.GRENADE, origin, dest, 0.5, new Vector3(), { totalMs }
    );
    expect(mid.x).toBeCloseTo(5, 5);
    expect(Math.abs(mid.y)).toBeLessThan(1e-6);
    // 0.5 * 9.81 * 0.5s * 0.5s
    expect(mid.z).toBeCloseTo(1.22625, 4);

    const atEnd = sampleSpellProjectilePosition(
      ProjectilePath.GRENADE, origin, dest, 1, new Vector3(), { totalMs }
    );
    expect(atEnd.distanceTo(dest)).toBeLessThan(1e-6);
  });

  it('high ballistic peaks near +30 mid-flight', () => {
    const mid = sampleSpellProjectilePosition(
      ProjectilePath.HIGH_BALLISTIC, origin, dest, 0.5, new Vector3()
    );
    expect(mid.z).toBeGreaterThan(20);
  });
});

describe('grenade flight', () => {
  const origin = new Vector3(0, 0, 1.5);
  const dest = new Vector3(20, 0, 0);
  const flatGround = (_x: number, y: number) => ({ z: 0, surfaceId: y >= 0 ? 3 : 4 });

  it('touches down at 80/90/95/100% of the chord, dropped onto the ground', () => {
    const plan = planGrenadeFlight(origin, dest, 2000, flatGround);
    expect(plan.map((w) => w.position.x)).toEqual([16, 18, 19, 20]);
    expect(plan.every((w) => w.position.z === 0)).toBe(true);
    expect(plan.map((w) => w.surfaceId)).toEqual([3, 3, 3, 3]);
  });

  it('spends 60/20/10/10% of the flight on the lob and the three hops', () => {
    const plan = planGrenadeFlight(origin, dest, 1999, flatGround);
    expect(plan.map((w) => w.durationMs)).toEqual([1199, 399, 199, 199]);
  });

  it('flies straight to the target when any waypoint is off the walkmesh', () => {
    const plan = planGrenadeFlight(origin, dest, 2000, (x) => (x > 18.5 ? undefined : { z: 0, surfaceId: 1 }));
    expect(plan).toHaveLength(1);
    expect(plan[0].position.equals(dest)).toBe(true);
    expect(plan[0].durationMs).toBe(2000);
    expect(plan[0].surfaceId).toBe(-1);
  });

  it('follows a gravity arc on each leg and reports the leg it is on', () => {
    const plan = planGrenadeFlight(origin, dest, 2000, flatGround);
    const out = new Vector3();
    expect(sampleGrenadeFlight(origin, plan, 600, out)).toBe(0);
    // Halfway through the 1.2s lob: lerp z 0.75 plus 0.5 * 9.81 * 0.6 * 0.6
    expect(out.x).toBeCloseTo(8, 5);
    expect(out.z).toBeCloseTo(0.75 + 1.7658, 4);

    expect(sampleGrenadeFlight(origin, plan, 1200, out)).toBe(1);
    expect(out.x).toBeCloseTo(16, 5);
    expect(out.z).toBeCloseTo(0, 5);

    expect(sampleGrenadeFlight(origin, plan, 1700, out)).toBe(2);
    expect(sampleGrenadeFlight(origin, plan, 1900, out)).toBe(3);
    expect(sampleGrenadeFlight(origin, plan, 2000, out)).toBe(4);
    expect(out.equals(dest)).toBe(true);
  });
});

describe('spellProjectileFacesFlight', () => {
  it('turns only projectiles whose projorientation is target or path', () => {
    expect(spellProjectileFacesFlight('target')).toBe(true);
    expect(spellProjectileFacesFlight('path')).toBe(true);
    expect(spellProjectileFacesFlight('')).toBe(false);
    expect(spellProjectileFacesFlight('****')).toBe(false);
    expect(spellProjectileFacesFlight(undefined)).toBe(false);
  });
});

describe('spellProjectileBezierMid', () => {
  it('raises grenade mid above the chord', () => {
    const mid = spellProjectileBezierMid(
      ProjectilePath.GRENADE,
      new Vector3(0, 0, 0),
      new Vector3(10, 0, 0)
    );
    expect(mid.z).toBeGreaterThan(0);
  });
});

describe('resolveDroidUtilityGateMs', () => {
  it('uses anim length minus 50ms like engine GetAnimationLength(0x2AF9)-0x32', () => {
    expect(resolveDroidUtilityGateMs(0.4)).toBe(350);
  });

  it('falls back to 300ms when length unavailable', () => {
    expect(resolveDroidUtilityGateMs(0)).toBe(300);
  });
});
