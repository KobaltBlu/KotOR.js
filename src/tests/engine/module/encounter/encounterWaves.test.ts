/**
 * @jest-environment node
 */
import { describe, expect, it } from "@jest/globals";
import {
  buildK1Wave,
  buildTSLWave,
  cheapestPoints,
  pointsFromChallengeRating,
  sortByChallengeRating,
  type K1WaveInput,
  type WaveCandidate,
} from "@engine/module/encounter/encounterWaves";

const c = (resref: string, cr: number, singleSpawn = 0, guaranteedCount = 0): WaveCandidate =>
  ({ resref, cr, singleSpawn, guaranteedCount });

/** Steps through the given values over and over. */
const sequence = (...values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length];
};

const names = (wave: { resref: string }[]) => wave.map((pick) => pick.resref);

const k1 = (creatures: WaveCandidate[], points: number, extra: Partial<K1WaveInput> = {}): K1WaveInput => ({
  creatures: sortByChallengeRating(creatures),
  points,
  pointsInUse: 0,
  recCreatures: 2,
  maxCreatures: 4,
  numberSpawned: 0,
  ...extra,
});

describe("pointsFromChallengeRating", () => {
  it("drops the fraction from 1 to 50", () => {
    expect(pointsFromChallengeRating(3.9)).toBeCloseTo(3.375);
    expect(pointsFromChallengeRating(0)).toBe(1);
    expect(pointsFromChallengeRating(50)).toBeCloseTo(Math.pow(1.5, 50));
  });

  it("uses the ladder between 0 and 1", () => {
    expect(pointsFromChallengeRating(0.5)).toBe(1);
    expect(pointsFromChallengeRating(0.4)).toBe(1);
    expect(pointsFromChallengeRating(0.33)).toBeCloseTo(1 / 1.5);
    expect(pointsFromChallengeRating(0.25)).toBeCloseTo(Math.pow(1.5, -2));
    expect(pointsFromChallengeRating(0.17)).toBeCloseTo(Math.pow(1.5, -3));
    expect(pointsFromChallengeRating(0.1)).toBeCloseTo(Math.pow(1.5, -4));
  });

  it("gives negative ratings a fraction of a point", () => {
    expect(pointsFromChallengeRating(-2)).toBeCloseTo(Math.pow(1.5, -2));
  });
});

describe("K1 waves", () => {
  it("sends the one-off leader along with the cheap creatures when the budget is small", () => {
    // The shyrack cave: a one-off alpha (8) and plain shyracks (6).
    const wave = buildK1Wave(k1([c("shyrack", 6), c("alpha", 8, 1)], 3.4));
    expect(names(wave)).toEqual(["alpha", "shyrack"]);
  });

  it("does not charge one-off creatures to the budget", () => {
    const wave = buildK1Wave(k1([c("alpha", 8, 1), c("rat", 1)], 3, { recCreatures: 1, maxCreatures: 6 }));
    expect(names(wave)).toEqual(["alpha", "rat", "rat"]);
  });

  it("fills missing places with the cheapest creatures", () => {
    const wave = buildK1Wave(k1([c("strong", 9), c("weak", 2), c("middle", 5)], 1, { recCreatures: 3 }));
    expect(names(wave)).toEqual(["weak", "weak", "weak"]);
  });

  it("moves on to stronger creatures once the cheap ones are one-offs that are out", () => {
    const wave = buildK1Wave(k1([c("boss", 9), c("scout", 1, 1)], 0.5, { recCreatures: 3 }), sequence(0));
    // Once from the one-off rule, once from the filling, as in the game.
    expect(names(wave)).toEqual(["scout", "scout", "boss"]);
  });

  it("splits a strong creature into cheaper ones when the wave is too small", () => {
    const wave = buildK1Wave(k1([c("strong", 6), c("weak", 2)], 11.5, { recCreatures: 4, maxCreatures: 6 }));
    expect(wave.length).toBeGreaterThanOrEqual(4);
    expect(new Set(names(wave))).toEqual(new Set(["weak"]));
  });

  it("draws at random between creatures of the same rating", () => {
    const wave = buildK1Wave(k1([c("a", 2), c("b", 2)], 6.75, { maxCreatures: 3 }), sequence(0, 0.6));
    expect(names(wave)).toEqual(["a", "b", "a"]);
  });

  it("never sends more than the encounter has room for", () => {
    const wave = buildK1Wave(k1([c("rat", 1)], 1000, { maxCreatures: 4, numberSpawned: 1 }));
    expect(wave).toHaveLength(3);
  });

  it("knows the cheapest creature of a table", () => {
    expect(cheapestPoints(sortByChallengeRating([c("weak", 1), c("strong", 4)]))).toBe(1.5);
    expect(cheapestPoints([])).toBe(0);
  });
});

describe("TSL waves", () => {
  it("sends the guaranteed number of each creature", () => {
    // The Peragus dormitories: two of one droid and one of the other.
    const wave = buildTSLWave([c("mining", 2, 0, 1), c("spider", 2, 0, 2)], 3, 3);
    expect(names(wave)).toEqual(["mining", "spider", "spider"]);
  });

  it("sends each one-off creature once, then fills up from the others", () => {
    const wave = buildTSLWave([c("officer", 3, 1), c("trooper", 1), c("gunner", 1)], 4, 4, sequence(0, 0, 0.9));
    expect(names(wave)).toEqual(["officer", "trooper", "gunner", "trooper"]);
  });

  it("picks a size from the recommended to the maximum count", () => {
    expect(buildTSLWave([c("rat", 1)], 2, 4, () => 0)).toHaveLength(2);
    expect(buildTSLWave([c("rat", 1)], 2, 4, () => 0.999)).toHaveLength(4);
  });

  it("stops at the one-offs when there is nothing else", () => {
    expect(names(buildTSLWave([c("twin1", 1, 1), c("twin2", 1, 1)], 5, 5))).toEqual(["twin1", "twin2"]);
    expect(buildTSLWave([], 2, 2)).toEqual([]);
  });
});
