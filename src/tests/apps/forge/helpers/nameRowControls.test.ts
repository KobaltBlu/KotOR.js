import { describe, expect, test } from '@jest/globals';
import { rowControlNames } from '@apps/forge/helpers/nameRowControls';

describe('names for the controls of a property row', () => {
  test('one control takes the caption', () => {
    expect(rowControlNames(' Tag ', 1)).toEqual(['Tag']);
  });

  test('a vector is told apart by axis', () => {
    expect(rowControlNames('Position', 3)).toEqual(['Position X', 'Position Y', 'Position Z']);
  });

  test('a longer row is numbered', () => {
    expect(rowControlNames('Weight', 5)[4]).toBe('Weight 5');
  });

  test('no caption gives no names', () => {
    expect(rowControlNames('  ', 2)).toEqual([]);
  });
});
