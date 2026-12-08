import { describe, expect, test } from '@jest/globals';
import { entryCameraDistance } from '@apps/forge/helpers/entryCameraDistance';

const entry = { x: 0, y: 0, z: 60 };
const facingY = { x: 0, y: 1 };

describe('entry camera distance', () => {
  test('stops at the end of the floor behind the entry', () => {
    // Floor runs from y = -3 to y = 10: a wall 3 units behind the entry.
    const floor = (_x: number, y: number) => (y >= -3 && y <= 10 ? 60 : null);
    expect(entryCameraDistance(entry, facingY, 8, floor)).toBe(3);
  });

  test('uses the full distance in an open room', () => {
    expect(entryCameraDistance(entry, facingY, 8, () => 60)).toBe(8);
  });

  test('floor on another level does not count', () => {
    const floor = (_x: number, y: number) => (y >= -2 ? 60 : 52);
    expect(entryCameraDistance(entry, facingY, 8, floor)).toBe(2);
  });

  test('no walkmesh under the entry keeps the full distance', () => {
    expect(entryCameraDistance(entry, facingY, 8, () => null)).toBe(8);
  });
});
