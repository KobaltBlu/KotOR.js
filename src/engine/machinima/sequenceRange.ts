import { sequenceDuration, type MachinimaSequence } from "@engine/machinima/MachinimaSequence";

/**
 * The part of a sequence that previews and takes play, between an in point and
 * an out point. Either can be left out, for the start or end of the sequence.
 *
 * @file sequenceRange.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** The shortest part that can be played. */
export const MIN_RANGE_SECONDS = 0.1;

/** The part to play, or null for the whole sequence. Points off the sequence, or too close together, count for nothing. */
export function sequenceRange(sequence: MachinimaSequence | null | undefined): { start: number; end: number } | null {
  if (!sequence?.range) return null;
  const total = sequenceDuration(sequence);
  const start = Math.max(0, sequence.range.in ?? 0);
  const end = Math.min(total, sequence.range.out ?? total);
  if (end - start < MIN_RANGE_SECONDS - 1e-6 || (start <= 0 && end >= total)) return null;
  return { start, end };
}

/** Set one point (null clears it). It takes the other away when they would cross. */
export function setRangePoint(sequence: MachinimaSequence, point: 'in' | 'out', t: number | null): void {
  const range = { ...sequence.range };
  if (t === null) delete range[point];
  else {
    range[point] = Math.round(Math.max(0, t) * 1000) / 1000;
    if (range.in !== undefined && range.out !== undefined && range.out - range.in < MIN_RANGE_SECONDS - 1e-6) delete range[point === 'in' ? 'out' : 'in'];
  }
  if (range.in === undefined && range.out === undefined) delete sequence.range;
  else sequence.range = range;
}
