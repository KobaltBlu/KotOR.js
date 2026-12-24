/**
 * @jest-environment node
 *
 * One-time URL flags: found with or without a value, and removed without
 * touching the rest of the address.
 */
import { describe, expect, test } from '@jest/globals';
import { hasUrlFlag, withoutUrlFlag } from '@apps/common/url/urlFlag';

const base = 'http://localhost:8080/game/';

describe('urlFlag', () => {
  test('found with or without a value', () => {
    expect(hasUrlFlag('forget-folder', `${base}?key=tsl&forget-folder`)).toBe(true);
    expect(hasUrlFlag('forget-folder', `${base}?forget-folder=1`)).toBe(true);
    expect(hasUrlFlag('forget-folder', `${base}?key=tsl`)).toBe(false);
  });

  test('removed, keeping the other parameters and the hash', () => {
    expect(withoutUrlFlag('forget-folder', `${base}?key=tsl&forget-folder&gpu=debug#top`)).toBe(`${base}?key=tsl&gpu=debug#top`);
    expect(withoutUrlFlag('forget-folder', `${base}?forget-folder=1`)).toBe(base);
  });
});
