import { describe, expect, test } from '@jest/globals';
import { scrubValue } from '@apps/forge/components/ui/ForgeScrubLabel';

describe('scrub labels', () => {
  test('move the value by step per pixel', () => {
    expect(scrubValue(1, 50, 0.01)).toBe(1.5);
    expect(scrubValue(1, -150, 0.01)).toBe(-0.5);
    expect(scrubValue(36.395, 10, 1)).toBe(46);
  });

  test('Shift is ten times faster and Alt ten times finer', () => {
    expect(scrubValue(0, 10, 0.01, { fast: true })).toBe(1);
    expect(scrubValue(0, 10, 0.01, { fine: true })).toBe(0.01);
  });

  test('results are rounded to the step, not float noise', () => {
    expect(scrubValue(0.1, 20, 0.01)).toBe(0.3);
  });
});
