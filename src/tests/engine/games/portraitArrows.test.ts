/**
 * Where the good and bad effect arrows sit in a party portrait, and which
 * single mark a portrait carries.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { portraitArrowTops, portraitMark } from '@engine/games/portraitArrows';

/** KotOR's leader portrait (57 high, arrows resting 23 down) and a member's (31 high, 13 down). */
const leader = (good: boolean) => ({ good, leader: true, portraitHeight: 57, restTop: 23 });
const member = (good: boolean) => ({ good, leader: false, portraitHeight: 31, restTop: 13 });

describe('effect arrows on a portrait', () => {
  it('rests a single arrow where the layout has it', () => {
    expect(portraitArrowTops(0, leader(true))).toEqual([]);
    expect(portraitArrowTops(1, leader(true))).toEqual([23]);
    expect(portraitArrowTops(1, member(false))).toEqual([13]);
  });

  it('spreads up to four around it, good ones downwards and bad ones upwards', () => {
    expect(portraitArrowTops(3, leader(true))).toEqual([13, 23, 33]);
    expect(portraitArrowTops(3, leader(false))).toEqual([33, 23, 13]);
    expect(portraitArrowTops(4, member(true))).toEqual([7, 12, 17, 22]);
  });

  it('fills the portrait from its top or bottom with five or more', () => {
    expect(portraitArrowTops(5, leader(true))).toEqual([1, 11, 21, 31, 41]);
    expect(portraitArrowTops(5, leader(false))).toEqual([40, 30, 20, 10, 0]);
    expect(portraitArrowTops(7, leader(true))).toEqual([1, 7, 14, 20, 27, 34, 41]);
    expect(portraitArrowTops(8, leader(false))).toEqual([40, 35, 29, 24, 18, 12, 6, 0]);
  });

  it('stops at nine for the leader and five for the others', () => {
    expect(portraitArrowTops(20, leader(true))).toHaveLength(9);
    expect(portraitArrowTops(20, member(true))).toHaveLength(5);
  });
});

describe('the mark on a portrait', () => {
  const who = (dead: boolean, level: boolean, weak: boolean) => ({ isDead: () => dead, canLevelUp: () => level, isDebilitated: () => weak });

  it('shows only the most serious one', () => {
    expect(portraitMark(who(true, true, true))).toBe('down');
    expect(portraitMark(who(false, true, true))).toBe('levelup');
    expect(portraitMark(who(false, false, true))).toBe('debilitated');
    expect(portraitMark(who(false, false, false))).toBe('none');
  });
});
