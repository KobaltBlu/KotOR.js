import { describe, expect, it } from '@jest/globals';
import { SteadySteps, seededRandom } from '@engine/combat-sim/SteadySteps';

const rolls = (random: () => number) => Array.from({ length: 5 }, random);

describe('steps with chance and the clock of their own', () => {
  it('gives the same numbers for the same seed and step, and others for the rest', () => {
    expect(rolls(seededRandom(7, 3))).toEqual(rolls(seededRandom(7, 3)));
    expect(rolls(seededRandom(7, 3))).not.toEqual(rolls(seededRandom(7, 4)));
    expect(rolls(seededRandom(7, 3))).not.toEqual(rolls(seededRandom(8, 3)));
  });

  it('spreads its numbers evenly from 0 up to 1', () => {
    const counts = new Array(10).fill(0);
    for (let step = 0; step < 2000; step++) {
      const roll = seededRandom(1, step)();
      expect(roll).toBeGreaterThanOrEqual(0);
      expect(roll).toBeLessThan(1);
      counts[Math.floor(roll * 10)]++;
    }
    for (const count of counts) expect(Math.abs(count - 200)).toBeLessThan(60);
  });

  it('moves the clock on by a step at a time, and not within one', () => {
    const steps = new SteadySteps(1, 0.05);
    const times: number[][] = [];
    for (let i = 0; i < 3; i++) steps.run(() => times.push([performance.now(), Date.now(), performance.now()]));
    expect(times[1][0]).toBe(times[1][2]);
    expect(times[1][0] - times[0][0]).toBeCloseTo(50);
    expect(times[2][1] - times[0][1]).toBe(100);
  });

  it('puts chance and the clock back, also when a step fails', () => {
    const { random } = Math;
    const { now } = performance;
    const date = Date.now;
    expect(() => new SteadySteps(1, 0.05).run(() => { throw new Error('no'); })).toThrow('no');
    expect(Math.random).toBe(random);
    expect(performance.now).toBe(now);
    expect(Date.now).toBe(date);
  });

  it('goes on from a step with the numbers it would have had by then', () => {
    const run = (steps: SteadySteps, count: number) => Array.from({ length: count }, () => {
      let roll = 0;
      steps.run(() => { roll = Math.random(); });
      return roll;
    });
    expect(run(new SteadySteps(3, 0.05, 2), 3)).toEqual(run(new SteadySteps(3, 0.05), 5).slice(2));
    const now = performance.now();
    new SteadySteps(3, 0.05, 1000).run(() => expect(performance.now() - now).toBeLessThan(1000));
  });
});
