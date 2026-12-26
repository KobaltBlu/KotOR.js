/**
 * Party experience rules: PercentXP scaling, Mentor bonus and NPC catch-up.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';

import {
  availableCatchUp,
  experienceMultiplier,
  joiningExperience,
  mentorBonusRate,
  readPercentXP,
  scaledExperience,
  spawnCatchUp,
} from '@engine/rules/partyExperience';

describe('partyExperience', () => {
  it('reads PercentXP cells', () => {
    expect(readPercentXP({ percentxp: '80' })).toBe(80);
    expect(readPercentXP({ percentxp: '****' })).toBeUndefined();
    expect(readPercentXP({ percentxp: '' })).toBeUndefined();
    expect(readPercentXP(undefined)).toBeUndefined();
  });

  it('scales by the NPC share and the general row', () => {
    expect(experienceMultiplier('Bastila', 80, 100)).toBeCloseTo(0.8);
    expect(experienceMultiplier('Player', undefined, 100)).toBe(1);
    expect(experienceMultiplier('Player', undefined, 50)).toBe(0.5);
    expect(experienceMultiplier('Player', undefined, undefined)).toBe(1);
  });

  it('gives no experience to the excluded tags', () => {
    expect(experienceMultiplier('remote', 100, 100)).toBe(0);
    expect(experienceMultiplier('204_B4D4', undefined, 100)).toBe(0);
  });

  it('rounds the award up', () => {
    expect(scaledExperience(25, 0.8)).toBe(20);
    expect(scaledExperience(11, 0.8)).toBe(9);
    expect(scaledExperience(100, 0)).toBe(0);
  });

  it('catches an available NPC up to its pool share or its level', () => {
    // Share 80% of 10000 beats a level 3 ladder (3000).
    expect(availableCatchUp(10000, 80, 3)).toBe(8000);
    // A level 5 ladder (10000) beats an 80% share of 1000: award the difference.
    expect(availableCatchUp(1000, 80, 5)).toBe(9200);
    expect(availableCatchUp(500, undefined, 1)).toBe(500);
  });

  it('catches a spawning NPC up so it lands on its pool share', () => {
    expect(spawnCatchUp(10000, 80, 8000)).toBe(0);
    const award = spawnCatchUp(10000, 80, 4000);
    expect(award).toBe(5000);
    expect(4000 + scaledExperience(award, 0.8)).toBe(8000);
    expect(spawnCatchUp(1000, undefined, 200)).toBe(800);
  });

  it('leaves the joining experience out of the pool share (K1)', () => {
    expect(joiningExperience(1000, 80, 3)).toBe(2200);
    expect(joiningExperience(10000, 80, 3)).toBe(0);
    const award = spawnCatchUp(1000, 80, 0, 2200);
    expect(scaledExperience(award, 0.8)).toBe(3000);
    expect(spawnCatchUp(1000, 80, 3000, 2200)).toBe(0);
  });

  it('raises the Mentor bonus with the mentor level', () => {
    expect(mentorBonusRate(0)).toBe(0);
    expect(mentorBonusRate(6)).toBe(0.03);
    expect(mentorBonusRate(7)).toBe(0.05);
    expect(mentorBonusRate(13)).toBe(0.07);
  });
});
