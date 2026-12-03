/** @jest-environment node */
import { describe, expect, test } from '@jest/globals';
import { chargenVitality } from '@engine/rules/chargen-vitality';

describe('chargenVitality', () => {
  test('base hit points + hit die + Constitution modifier', () => {
    expect(chargenVitality(8, 10, 14)).toBe(20);
    expect(chargenVitality(8, 10, 8)).toBe(17);
    expect(chargenVitality(8, 10, 10)).toBe(18);
  });

  test('odd Constitution rounds the modifier down', () => {
    expect(chargenVitality(0, 8, 9)).toBe(7);
    expect(chargenVitality(0, 8, 15)).toBe(10);
  });
});
