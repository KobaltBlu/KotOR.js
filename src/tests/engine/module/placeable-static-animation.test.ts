/**
 * Static placeables still update their model's animation: TSL 001EBO's
 * kreia_corpse is Static and must hold its "dead" pose instead of standing in
 * bind pose. Placeable has a window-dependent import graph, so this checks the
 * update gate in source.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import * as fs from 'fs';
import { srcPath } from '@/tests/helpers/paths';

describe('Placeable.update model animation', () => {
  const src = fs.readFileSync(srcPath('engine', 'module', 'Placeable.ts'), 'utf8');
  const update = src.match(/\n {2}update\(delta = 0\)\{[\s\S]*?\n {2}\}/)?.[0] ?? '';

  it('updates the model of any visible placeable', () => {
    expect(update).toMatch(/if\(this\.model\.visible\)\{\s*this\.model\.update\(delta\);/);
  });

  it('does not skip static placeables', () => {
    expect(update).not.toMatch(/!this\.static\)\{\s*this\.model\.update/);
  });
});
