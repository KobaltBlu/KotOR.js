import { describe, expect, test } from '@jest/globals';
import { rovingIndex } from '@apps/forge/helpers/rovingKeys';

describe('arrow keys along a row', () => {
  test('goes round at both ends', () => {
    expect(rovingIndex('ArrowRight', 2, 3)).toBe(0);
    expect(rovingIndex('ArrowLeft', 0, 3)).toBe(2);
    expect(rovingIndex('Home', 2, 3)).toBe(0);
    expect(rovingIndex('End', 0, 3)).toBe(2);
  });

  test('a menu starts at the end that the key points away from', () => {
    expect(rovingIndex('ArrowDown', -1, 4, 'vertical')).toBe(0);
    expect(rovingIndex('ArrowUp', -1, 4, 'vertical')).toBe(3);
  });

  test('other keys and empty rows lead nowhere', () => {
    expect(rovingIndex('ArrowDown', 0, 3)).toBeUndefined();
    expect(rovingIndex('x', 0, 3)).toBeUndefined();
    expect(rovingIndex('End', 0, 0)).toBeUndefined();
  });
});
