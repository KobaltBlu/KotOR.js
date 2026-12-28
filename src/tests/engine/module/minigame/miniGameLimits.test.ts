/**
 * @jest-environment node
 *
 * Values the games refuse leave the old one in place.
 */
import { describe, expect, it } from '@jest/globals';
import { setBulletTarget, setBulletValue, setFollowerValue, setTargetingValue, setTrackLoops } from '@engine/module/minigame/miniGameLimits';

describe('minigame values', () => {
  it('keeps hit points above 0 and sizes and times at 0 or more', () => {
    const f = { hit_points: 100, max_hps: 100, sphere_radius: 2, invince_period: 1, num_loops: 1 };
    setFollowerValue(f, 'hit_points', 0);
    setFollowerValue(f, 'max_hps', -5);
    setFollowerValue(f, 'sphere_radius', -1);
    setFollowerValue(f, 'invince_period', -1);
    expect(f).toEqual({ hit_points: 100, max_hps: 100, sphere_radius: 2, invince_period: 1, num_loops: 1 });
    setFollowerValue(f, 'hit_points', 30);
    setFollowerValue(f, 'invince_period', 0);
    expect([f.hit_points, f.invince_period]).toEqual([30, 0]);
  });

  it('lets only the player count more than one lap', () => {
    const f = { hit_points: 1, max_hps: 1, sphere_radius: 1, invince_period: 1, num_loops: 1 };
    for(const bad of [0, -2]){ setTrackLoops(f, bad, true); }
    setTrackLoops(f, 3, false);
    expect(f.num_loops).toBe(1);
    setTrackLoops(f, 3, true);
    expect(f.num_loops).toBe(3);
    setTrackLoops(f, -1, false);
    expect(f.num_loops).toBe(-1);
  });

  it('checks the bullets and the aim of a gun bank', () => {
    const bullet = { speed: 5, lifespan: 2, target_type: 1 };
    setBulletValue(bullet, 'speed', -1);
    setBulletValue(bullet, 'lifespan', 0);
    setBulletTarget(bullet, 0x10);
    expect(bullet).toEqual({ speed: 5, lifespan: 2, target_type: 1 });
    setBulletTarget(bullet, 3);
    expect(bullet.target_type).toBe(3);

    const bank = { horizSpread: 10, vertSpread: 10, sensingRadius: 50, inaccuracy: 1 };
    setTargetingValue(bank, 'horizSpread', -2);
    setTargetingValue(bank, 'vertSpread', -1);
    setTargetingValue(bank, 'sensingRadius', -1);
    setTargetingValue(bank, 'inaccuracy', -1);
    expect(bank).toEqual({ horizSpread: 10, vertSpread: -1, sensingRadius: 50, inaccuracy: 1 });
  });
});
