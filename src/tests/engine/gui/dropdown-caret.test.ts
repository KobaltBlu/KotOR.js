/**
 * The drop-down caret's size, and the generated chevron's two bars.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { CARET_MAX, CARET_MIN, caretSize, chevronBars } from '@engine/gui/dropdown/dropDownCaret';

const generated = { width: 0, height: 0, image: '' };

describe('caretSize', () => {
  it('is 40% of the control height, clamped, and wider than tall', () => {
    expect(caretSize(25, generated)).toEqual({ width: 10, height: 6 });
    expect(caretSize(4, generated).width).toBe(CARET_MIN);
    expect(caretSize(400, generated).width).toBe(CARET_MAX);
  });

  it('honours CARET WIDTH and HEIGHT', () => {
    expect(caretSize(25, { width: 14, height: 9, image: '' })).toEqual({ width: 14, height: 9 });
    expect(caretSize(25, { width: 14, height: 0, image: '' })).toEqual({ width: 14, height: 6 });
  });

  it('keeps an image override square unless sized', () => {
    expect(caretSize(25, { width: 0, height: 0, image: 'downarrow' })).toEqual({ width: 10, height: 10 });
  });
});

describe('chevronBars', () => {
  it('is two mirrored bars meeting at the bottom middle', () => {
    const [left, right] = chevronBars(12, 7);
    expect(left.x).toBeCloseTo(-right.x);
    expect(left.y).toBeCloseTo(right.y);
    expect(left.length).toBeCloseTo(right.length);
    // Down-right, then up-right.
    expect(left.angle).toBeLessThan(0);
    expect(right.angle).toBeGreaterThan(0);
    expect(left.angle).toBeCloseTo(-right.angle);
  });

  it('stays inside its box', () => {
    for(const bar of chevronBars(16, 9)){
      const dx = Math.cos(bar.angle) * bar.length / 2;
      const dy = Math.sin(bar.angle) * bar.length / 2;
      for(const [x, y] of [[bar.x - dx, bar.y - dy], [bar.x + dx, bar.y + dy]]){
        expect(Math.abs(x)).toBeLessThanOrEqual(8 + bar.thickness / 2);
        expect(Math.abs(y)).toBeLessThanOrEqual(4.5 + bar.thickness / 2);
      }
    }
  });

  it('keeps a visible stroke at small sizes', () => {
    for(const bar of chevronBars(6, 3)) expect(bar.thickness).toBeGreaterThanOrEqual(1.5);
  });
});
