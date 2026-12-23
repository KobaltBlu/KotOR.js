import { trackDuration, type MachinimaTrack } from "@engine/machinima/MachinimaTrack";

/**
 * The part of a track that previews and takes play, between an in point and
 * an out point. Either can be left out, for the start or end of the track.
 *
 * @file trackRange.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** The shortest part that can be played. */
export const MIN_RANGE_SECONDS = 0.1;

/** The part to play, or null for the whole track. Points off the track, or too close together, count for nothing. */
export function trackRange(track: MachinimaTrack | null | undefined): { start: number; end: number } | null {
  if (!track?.range) return null;
  const total = trackDuration(track);
  const start = Math.max(0, track.range.in ?? 0);
  const end = Math.min(total, track.range.out ?? total);
  if (end - start < MIN_RANGE_SECONDS - 1e-6 || (start <= 0 && end >= total)) return null;
  return { start, end };
}

/** Set one point (null clears it). It takes the other away when they would cross. */
export function setRangePoint(track: MachinimaTrack, point: 'in' | 'out', t: number | null): void {
  const range = { ...track.range };
  if (t === null) delete range[point];
  else {
    range[point] = Math.round(Math.max(0, t) * 1000) / 1000;
    if (range.in !== undefined && range.out !== undefined && range.out - range.in < MIN_RANGE_SECONDS - 1e-6) delete range[point === 'in' ? 'out' : 'in'];
  }
  if (range.in === undefined && range.out === undefined) delete track.range;
  else track.range = range;
}
