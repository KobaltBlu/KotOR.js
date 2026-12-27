import { describe, expect, it } from '@jest/globals';
import { fewerCredits, fewerItems, moreCredits, moreItems } from '@engine/games/amountSteps';

const walk = (from: number, most: number, step: typeof moreCredits, count: number) => {
  const seen = [from];
  while(seen.length <= count) seen.push(step(seen[seen.length - 1], most));
  return seen;
};

describe('picking how many credits', () => {
  it('takes bigger steps for bigger sums', () => {
    expect(walk(8, 5000, moreCredits, 5)).toEqual([8, 9, 10, 15, 20, 25]);
    expect(walk(90, 5000, moreCredits, 4)).toEqual([90, 95, 100, 150, 200]);
    expect(walk(950, 5000, moreCredits, 3)).toEqual([950, 1000, 1500, 2000]);
  });

  it('comes back the same way', () => {
    expect(walk(2000, 5000, fewerCredits, 4)).toEqual([2000, 1500, 1000, 950, 900]);
    expect(walk(100, 5000, fewerCredits, 2)).toEqual([100, 95, 90]);
    expect(walk(10, 5000, fewerCredits, 2)).toEqual([10, 9, 8]);
  });

  it('stops at everything, then goes round', () => {
    expect(walk(150, 173, moreCredits, 3)).toEqual([150, 173, 1, 2]);
    expect(walk(2, 173, fewerCredits, 3)).toEqual([2, 1, 173, 150]);
    expect([moreCredits(1, 1), fewerCredits(1, 1)]).toEqual([1, 1]);
  });

  it('goes down to nothing where that is allowed', () => {
    expect([moreCredits(0, 50, 0), moreCredits(50, 50, 0), fewerCredits(1, 50, 0), fewerCredits(0, 50, 0)]).toEqual([1, 0, 0, 50]);
    expect([moreCredits(0, 0, 0), fewerCredits(0, 0, 0)]).toEqual([0, 0]);
  });
});

describe('picking how many items', () => {
  it('reaches every number and goes round', () => {
    expect(walk(11, 14, moreItems(1), 4)).toEqual([11, 12, 13, 14, 1]);
    expect(walk(2, 14, fewerItems(1), 3)).toEqual([2, 1, 14, 13]);
  });

  it('stops at the ends when taking tens', () => {
    expect(walk(1, 25, moreItems(10), 4)).toEqual([1, 11, 21, 25, 1]);
    expect(walk(25, 25, fewerItems(10), 4)).toEqual([25, 15, 5, 1, 25]);
  });
});
