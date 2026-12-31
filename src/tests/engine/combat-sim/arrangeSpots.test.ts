import { describe, expect, test } from '@jest/globals';
import { arrangeSpots } from '@engine/combat-sim/arrangeSpots';

const spots = (...args: Parameters<typeof arrangeSpots>) => arrangeSpots(...args).map((spot) => spot.map((n) => Math.round(n * 100) / 100 + 0));

describe('arrangeSpots', () => {
  test('one stands on the spot', () => expect(spots(1, 'ring', 3)).toEqual([[0, 0]]));
  test('a line is centred on the spot', () => expect(spots(3, 'line', 2)).toEqual([[0, -2], [0, 0], [0, 2]]));
  test('a ring is around the spot', () => expect(spots(4, 'ring', 3)).toEqual([[3, 0], [0, 3], [-3, 0], [0, -3]]));
  test('a group stands in rows', () => expect(spots(4, 'group', 2)).toEqual([[-1, -1], [-1, 1], [1, -1], [1, 1]]));
});
