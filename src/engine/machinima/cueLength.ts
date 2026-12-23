import type { MachinimaCue, MachinimaCueType } from "@engine/machinima/MachinimaTrack";
import { FILTER_CUE_SECONDS } from "@engine/machinima/filters";
import { FOCUS_CUE_SECONDS } from "@engine/machinima/focus";

/**
 * How long cues last. Some types take a set time (a fade, a filter easing in,
 * a change of speed), each kept in a field of its own; the timeline draws
 * them at that length and a drag changes it.
 *
 * @file cueLength.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

type LengthField = 'duration' | 'ramp' | 'blend' | 'hold';

/** The field that holds a type's length, and what it is when left out (undefined: it depends on who plays it). */
const LENGTHS: Partial<Record<MachinimaCueType, { field: LengthField; seconds?: number }>> = {
  anim: { field: 'duration' },
  flourish: { field: 'hold' },
  timeScale: { field: 'ramp', seconds: 0 },
  fade: { field: 'duration', seconds: 1 },
  letterbox: { field: 'duration', seconds: 0.75 },
  filter: { field: 'duration', seconds: FILTER_CUE_SECONDS },
  focus: { field: 'duration', seconds: FOCUS_CUE_SECONDS },
  lookAtTag: { field: 'blend', seconds: 0.75 },
};

/** The shortest an animation can be made by dragging. */
const MIN_ANIM_SECONDS = 0.1;

const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;

/** How many seconds a cue lasts by its own settings; undefined for one with no set length. */
export function cueLength(cue: MachinimaCue): number | undefined {
  const length = LENGTHS[cue.type];
  if (!length) return undefined;
  const own = (cue as unknown as Partial<Record<LengthField, number>>)[length.field];
  // An animation with no hold, or none to speak of, plays once.
  if (own === undefined || (cue.type === 'anim' && own <= 0)) return length.seconds;
  return Math.max(0, own);
}

/** Give a cue another length. `natural` is what an animation takes by itself, where the length is left out again. */
export function setCueLength(cue: MachinimaCue, seconds: number, natural?: number): void {
  const field = LENGTHS[cue.type]?.field;
  if (!field || !Number.isFinite(seconds)) return;
  const fields = cue as unknown as Partial<Record<LengthField, number>>;
  const length = Math.round(Math.max(cue.type === 'anim' ? MIN_ANIM_SECONDS : 0, seconds) * 1000) / 1000;
  if ((natural !== undefined && near(seconds, natural)) || (cue.type === 'timeScale' && !length)) delete fields[field];
  else fields[field] = length;
}

/** The nearest of `points` to `t` within `reach`, or undefined when none is that near. */
export function snapPoint(t: number, points: readonly number[], reach: number): number | undefined {
  let best: number | undefined;
  for (const point of points) {
    const off = Math.abs(point - t);
    if (off <= reach && (best === undefined || off < Math.abs(best - t))) best = point;
  }
  return best;
}
