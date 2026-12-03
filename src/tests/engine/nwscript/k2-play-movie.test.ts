/**
 * TSL PlayMovie(sMovie, nStreamingMusic): the second argument only keeps the
 * music playing — the player can always skip the movie (the opening crawl
 * passes FALSE).
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import * as fs from 'fs';
import { srcPath } from '@/tests/helpers/paths';

describe('TSL PlayMovie', () => {
  it('always plays the movie skippable', () => {
    const src = fs.readFileSync(srcPath('engine', 'nwscript', 'NWScriptDefK2.ts'), 'utf8');
    const action = src.match(/733: \{[\s\S]*?name: 'PlayMovie'[\s\S]*?\n {2}\},/)?.[0] ?? '';
    expect(action).toMatch(/playMovie\(args\[0\], true\)/);
    expect(action).not.toMatch(/playMovie\(args\[0\], !!args\[1\]\)/);
  });
});
