/** Something on the timeline: a stretch of time, and room for its label. */
export interface TimelineSpan {
  at: number;
  until: number;
  label: string;
}

export interface PlacedSpan<T> {
  span: T;
  row: number;
  left: number;
  width: number;
}

const LETTER = 7;
const PADDING = 16;
const GAP = 3;

/** Give each span a place in pixels, on the first row where neither it nor its label runs into another. */
export function layOutTimeline<T extends TimelineSpan>(spans: readonly T[], scale: number, widest: number): { placed: PlacedSpan<T>[]; rows: number } {
  const ends: number[] = [];
  const placed = [...spans].sort((a, b) => a.at - b.at).map((span): PlacedSpan<T> => {
    const room = span.label.length * LETTER + PADDING;
    const width = Math.min(widest, Math.max(room, (span.until - span.at) * scale));
    // One at the very end is moved back rather than cut off.
    const left = Math.max(0, Math.min(span.at * scale, widest - width));
    let row = ends.findIndex((end) => end + GAP <= left);
    if (row < 0) row = ends.length;
    ends[row] = left + width;
    return { span, row, left, width };
  });
  return { placed, rows: ends.length };
}
