import { describe, expect, test } from '@jest/globals';
import { layOutTimeline } from '@apps/forge/combat-sim/layOutTimeline';

const span = (at: number, until: number, label = 'Hit') => ({ at, until, label });

describe('layOutTimeline', () => {
  test('a stretch of time is as wide as it is long, and never narrower than its label', () => {
    const { placed } = layOutTimeline([span(1, 4), span(6, 6, 'A long label')], 100, 1000);
    expect(placed[0]).toMatchObject({ left: 100, width: 300 });
    expect(placed[1].left).toBe(600);
    expect(placed[1].width).toBeGreaterThan(12 * 6);
  });

  test('things that would overlap get rows of their own, and rows are used again', () => {
    const { placed, rows } = layOutTimeline([span(5, 6), span(0, 3), span(1, 2)], 100, 1000);
    expect(placed.map(({ span: { at }, row }) => [at, row])).toEqual([[0, 0], [1, 1], [5, 0]]);
    expect(rows).toBe(2);
  });

  test('one at the very end stays inside', () => {
    const [{ left, width }] = layOutTimeline([span(10, 10)], 100, 1000).placed;
    expect(left + width).toBe(1000);
  });

  test('a label longer than all the room there is is cut to it', () => {
    expect(layOutTimeline([span(1, 2, 'A label with much to say')], 10, 100).placed[0]).toMatchObject({ left: 0, width: 100 });
  });
});
