import { describe, expect, test } from '@jest/globals';
import { fitSidePanes } from '@apps/forge/helpers/fitSidePanes';

describe('side pane widths', () => {
  test('are left alone while there is room', () => {
    expect(fitSidePanes(1600, 300, 360)).toEqual([300, 360]);
  });

  test('shrink together so the middle keeps its share', () => {
    const [west, east] = fitSidePanes(850, 280, 340);
    expect(west + east).toBeLessThanOrEqual(850 * 0.55);
    expect(west / east).toBeCloseTo(280 / 340, 1);
  });

  test('stay wide enough to read', () => {
    expect(fitSidePanes(400, 280, 340)).toEqual([170, 170]);
    expect(fitSidePanes(400, 52, 340)[0]).toBe(52);
  });
});
