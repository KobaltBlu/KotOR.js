/**
 * Where a drop-down's list opens, how many rows it shows, and which row a
 * typed letter or Home / End / Page keys light.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { jumpIndex, placePopup, typeAheadIndex } from '@engine/gui/dropdown/dropDownPopup';

const base = { anchorHeight: 28, rowHeight: 28, frame: 18, viewTop: 0, viewBottom: 600 };

describe('placePopup', () => {
  it('opens below with up to MAXROWS rows', () => {
    const p = placePopup({ ...base, anchorTop: 100, count: 20, maxRows: 8 });
    expect(p).toEqual({ top: 128, height: 8 * 28 + 18, rows: 8, upward: false });
  });

  it('shows every item when there are fewer than MAXROWS', () => {
    const p = placePopup({ ...base, anchorTop: 100, count: 3, maxRows: 8 });
    expect(p.rows).toBe(3);
    expect(p.height).toBe(3 * 28 + 18);
  });

  it('flips upward near the bottom edge', () => {
    const p = placePopup({ ...base, anchorTop: 500, count: 6, maxRows: 8 });
    expect(p.upward).toBe(true);
    expect(p.rows).toBe(6);
    expect(p.top + p.height).toBe(500);
  });

  it('takes the roomier side, with fewer rows, when neither side fits', () => {
    // 150px above, 92px below: the list goes up with what fits there.
    const p = placePopup({ ...base, viewBottom: 270, anchorTop: 150, count: 20, maxRows: 8 });
    expect(p.upward).toBe(true);
    expect(p.rows).toBe(Math.floor((150 - 18) / 28));
    expect(p.top).toBeGreaterThanOrEqual(0);
  });

  it('never shows fewer than one row', () => {
    const p = placePopup({ ...base, viewBottom: 40, anchorTop: 10, count: 5, maxRows: 8 });
    expect(p.rows).toBe(1);
  });
});

describe('typeAheadIndex', () => {
  const labels = ['Original', 'Performance', 'Balanced', 'High', 'Ultra', 'hidden'];

  it('finds the next label starting with the letter, ignoring case', () => {
    expect(typeAheadIndex(labels, 0, 'b')).toBe(2);
    expect(typeAheadIndex(labels, 0, 'B')).toBe(2);
  });

  it('cycles through matches and wraps round', () => {
    expect(typeAheadIndex(labels, -1, 'h')).toBe(3);
    expect(typeAheadIndex(labels, 3, 'h')).toBe(5);
    expect(typeAheadIndex(labels, 5, 'h')).toBe(3);
  });

  it('returns -1 when nothing matches', () => {
    expect(typeAheadIndex(labels, 0, 'z')).toBe(-1);
    expect(typeAheadIndex([], 0, 'a')).toBe(-1);
    expect(typeAheadIndex(labels, 0, 'ab')).toBe(-1);
  });
});

describe('jumpIndex', () => {
  it('jumps to the ends and by a page, clamped', () => {
    expect(jumpIndex('Home', 5, 20, 8)).toBe(0);
    expect(jumpIndex('End', 5, 20, 8)).toBe(19);
    expect(jumpIndex('PageDown', 5, 20, 8)).toBe(13);
    expect(jumpIndex('PageDown', 15, 20, 8)).toBe(19);
    expect(jumpIndex('PageUp', 5, 20, 8)).toBe(0);
    expect(jumpIndex('PageUp', 12, 20, 8)).toBe(4);
  });

  it('ignores other keys and empty lists', () => {
    expect(jumpIndex('a', 0, 5, 8)).toBeUndefined();
    expect(jumpIndex('Home', 0, 0, 8)).toBeUndefined();
  });
});
