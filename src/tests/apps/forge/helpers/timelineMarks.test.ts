import { describe, expect, test } from '@jest/globals';
import { timelineMarks } from '@apps/forge/helpers/timelineMarks';

describe('timeline ruler', () => {
  test('close up it shows fractions of a second', () => {
    expect(timelineMarks(1, 250).map((mark) => mark.label)).toEqual(['0:00.00', '0:00.25', '0:00.50', '0:00.75', '0:01.00']);
    expect(timelineMarks(1, 150).map((mark) => mark.label)).toEqual(['0:00.0', '0:00.5', '0:01.0']);
  });

  test('from afar it shows whole seconds and minutes', () => {
    expect(timelineMarks(62, 2).map((mark) => mark.label)).toEqual(['0:00', '0:30', '1:00']);
    expect(timelineMarks(3, 60).map((mark) => mark.time)).toEqual([0, 1, 2, 3]);
  });

  test('an empty timeline has no marks', () => {
    expect(timelineMarks(0, 100)).toEqual([]);
    expect(timelineMarks(5, 0)).toEqual([]);
  });
});
