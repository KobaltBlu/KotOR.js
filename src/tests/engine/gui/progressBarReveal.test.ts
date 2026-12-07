/**
 * Vertical progress bars reveal part of a full-size texture instead of
 * squashing it, so curved bars keep their curve as they drain.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { revealVerticalUvs } from '@engine/gui/progressBarReveal';

// TL, TR, BL, BR (u, v) for an unrotated quad with v = 1 at the top.
const FULL = [0, 1, 1, 1, 0, 0, 1, 0];

describe('revealVerticalUvs', () => {
  it('keeps the bottom of the texture for a bar that fills from the bottom', () => {
    expect(revealVerticalUvs(FULL, 0.4, false)).toEqual([0, 0.4, 1, 0.4, 0, 0, 1, 0]);
  });

  it('moves both top corners together so the texture is not sheared', () => {
    const uvs = revealVerticalUvs(FULL, 0.25, false);
    expect(uvs[1]).toBe(uvs[3]);
  });

  it('keeps the top of the texture for a bar that fills from the top', () => {
    expect(revealVerticalUvs(FULL, 0.4, true)).toEqual([0, 1, 1, 1, 0, 0.6, 1, 0.6]);
  });

  it('leaves a full bar unchanged and clamps the fraction', () => {
    expect(revealVerticalUvs(FULL, 1, false)).toEqual(FULL);
    expect(revealVerticalUvs(FULL, 3, true)).toEqual(FULL);
  });
});
