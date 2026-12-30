import { describe, expect, it } from '@jest/globals';
import { SWPortrait } from '@engine/rules/SWPortrait';

describe('a portrait that follows alignment', () => {
  const portrait = Object.assign(new SWPortrait(), {
    baseresref: 'plain', baseresrefe: 'e', baseresrefve: 've', baseresrefvve: 'vve', baseresrefvvve: 'vvve',
  });

  it.each([
    [100, 'plain'], [50, 'plain'], [41, 'plain'],
    [40, 'e'], [31, 'e'], [30, 've'], [21, 've'], [20, 'vve'], [11, 'vve'], [10, 'vvve'], [0, 'vvve'],
  ])('at %i is %s', (goodEvil, name) => {
    expect(portrait.getPortraitGoodEvil(goodEvil)).toBe(name);
  });

  it('is the plain one where it has no darker one', () => {
    const plain = Object.assign(new SWPortrait(), { baseresref: 'plain', baseresrefe: 'e' });
    expect(plain.getPortraitGoodEvil(30)).toBe('plain');
    expect(plain.getPortraitGoodEvil(0)).toBe('plain');
  });
});
