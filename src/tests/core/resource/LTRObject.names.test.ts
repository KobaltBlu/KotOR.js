/**
 * Random names: how they end, start over and are filtered.
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { LTRObject } from '@core/resource/LTRObject';

const N = 28;
const none = () => new Array(N).fill(0);
/** Always gives this letter. */
const only = (letter: string) => none().map((_, i) => (i >= letter.charCodeAt(0) - 97 ? 1 : 0));

/** A table that starts "abc", goes on with `middle` and ends with `last` after any letters. */
function table(middle: number[], last: number[]): LTRObject {
  const ltr = new LTRObject(new Uint8Array(0));
  ltr.charCount = N;
  ltr.singleArray = [only('a'), none(), none()];
  ltr.doubleArray = Array.from({ length: N }, () => [only('b'), none(), none()]);
  ltr.tripleArray = Array.from({ length: N }, () => Array.from({ length: N }, () => [only('c'), middle, last]));
  return ltr;
}

/** Each number is one roll; the last one repeats. */
function rolls(...values: number[]) {
  let at = 0;
  return jest.spyOn(Math, 'random').mockImplementation(() => values[Math.min(at++, values.length - 1)]);
}

afterEach(() => { jest.restoreAllMocks(); });

describe('LTRObject.getName', () => {
  it('ends one short of the limit whatever the roll', () => {
    rolls(0.99);
    expect(table(only('m'), only('z')).getName(6)).toBe('Abcmmz');
    expect(table(only('m'), only('z')).getName()).toBe('Abc' + 'm'.repeat(8) + 'z');
  });

  it('gives up after five starts without a last letter', () => {
    rolls(0);
    const ltr = table(only('m'), none());
    const starts = jest.spyOn(ltr as any, 'firstThree');
    expect(ltr.getName()).toBe('');
    expect(starts).toHaveBeenCalledTimes(5);
  });

  it('drops a letter when nothing can follow it', () => {
    const ltr = table(none(), only('z'));
    ltr.tripleArray[1][2][1] = only('d');
    // Three to start, then roll + "end here?" pairs: d follows c, nothing follows d, then it ends.
    rolls(0, 0, 0, 0, 0.99, 0, 0.99, 0, 0);
    expect(ltr.getName()).toBe('Abcz');
  });

  it('makes a blocked name again, without the limit', () => {
    rolls(0.99);
    const seen: string[] = [];
    const name = table(only('m'), only('z')).getName(5, (n) => { seen.push(n); return n === 'Abcmz'; });
    expect(seen[0]).toBe('Abcmz');
    expect(name).toBe('Abc' + 'm'.repeat(8) + 'z');
  });
});
