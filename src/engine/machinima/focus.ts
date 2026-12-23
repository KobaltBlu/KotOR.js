import type { CameraKey, CameraShot, MachinimaSequence } from "@engine/machinima/MachinimaSequence";
import { cameraMove } from "@engine/machinima/cameraEval";
import { isGameShot, shotAt, shotRanges } from "@engine/machinima/sequenceShots";

/**
 * The camera's focus: what stays sharp, how much depth around it does, and
 * how far everything else goes soft. A sequence has a focus throughout, a shot
 * can have its own, and so can a key, which pulls focus as the camera moves to
 * it. It comes from the time alone, so scrubbing shows what a take will.
 *
 * @file focus.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** `tag` or `distance` says what is sharp; the tag wins when both are given. */
export interface CameraFocus {
  /** An object to keep sharp wherever it and the camera go (`pc`, a tag, `@name`). */
  tag?: string;
  /** Or a fixed distance ahead of the camera, in metres. */
  distance?: number;
  /** Metres of depth that stay sharp around it (default FOCUS_RANGE). */
  range?: number;
  /** How soft the rest goes, 0 to 1 (default FOCUS_AMOUNT). */
  amount?: number;
}

/** Enough to keep a whole person sharp, arms and all. */
export const FOCUS_RANGE = 1.5;
export const FOCUS_AMOUNT = 0.5;
/** The nearest the lens focuses, in metres (also for an object behind the camera). */
export const FOCUS_NEAREST = 0.1;

/** A focus worked out for one frame. An amount of 0 is all sharp. */
export interface FocusLook { distance: number; range: number; amount: number }

/** How far ahead of the camera an object is, or undefined when it is not here. */
export type FocusDistance = (tag: string) => number | undefined;

const ALL_SHARP: Readonly<FocusLook> = Object.freeze({ distance: 10, range: FOCUS_RANGE, amount: 0 });

export function focusLook(focus: CameraFocus | null | undefined, distanceTo: FocusDistance): FocusLook {
  const distance = !focus ? undefined : focus.tag !== undefined ? distanceTo(focus.tag) : focus.distance;
  if (!focus || distance === undefined) return ALL_SHARP;
  return { distance: Math.max(FOCUS_NEAREST, distance), range: focus.range ?? FOCUS_RANGE, amount: focus.amount ?? FOCUS_AMOUNT };
}

/** Part way through a pull. The distance moves as a focus ring does, slower up close. */
export function mixFocus(a: FocusLook, b: FocusLook, u: number): FocusLook {
  if (u <= 0) return a;
  if (u >= 1) return b;
  const amount = a.amount + (b.amount - a.amount) * u;
  // From or to all sharp there is nothing to pull between: only the softness changes.
  if (!a.amount) return { ...b, amount };
  if (!b.amount) return { ...a, amount };
  return { distance: 1 / (1 / a.distance + (1 / b.distance - 1 / a.distance) * u), range: a.range + (b.range - a.range) * u, amount };
}

/** The focus at time `t`: the sequence's or the shot's, pulled between keys that have their own. */
export function focusAt(sequence: Pick<MachinimaSequence, 'focus' | 'tracks'>, t: number, distanceTo: FocusDistance): FocusLook {
  const range = shotAt(shotRanges(sequence), t);
  return range ? shotFocus(sequence, range.shot, t - range.start, distanceTo) : focusLook(sequence.focus, distanceTo);
}

/** The focus `into` seconds into a shot. */
export function shotFocus(sequence: Pick<MachinimaSequence, 'focus'>, shot: CameraShot, into: number, distanceTo: FocusDistance): FocusLook {
  const own = shot.focus !== undefined ? shot.focus : sequence.focus;
  if (isGameShot(shot) || !shot.keys.length) return focusLook(own, distanceTo);
  const { a, b, u } = cameraMove(shot, into);
  const of = (key: CameraKey) => focusLook(key.focus !== undefined ? key.focus : own, distanceTo);
  return b && u > 0 ? mixFocus(of(a), of(b), u) : of(a);
}

/** What a focus is called in the studio. */
export function focusName(focus: CameraFocus | null | undefined): string {
  if (!focus || focus.amount === 0) return 'all sharp';
  return focus.tag !== undefined ? focus.tag || 'pc' : `${focus.distance} m`;
}

/** Problems with a focus from a file, each starting with `where`. */
export function checkFocus(input: unknown, where: string, errors: string[]): void {
  if (!input || typeof input !== 'object' || Array.isArray(input)) { errors.push(`${where} must be an object`); return; }
  const f = input as Record<string, unknown>;
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  if (f.tag === undefined && f.distance === undefined) errors.push(`${where} needs a tag or a distance`);
  if (f.tag !== undefined && typeof f.tag !== 'string') errors.push(`${where}.tag must be a string`);
  if (f.distance !== undefined && (!num(f.distance) || f.distance <= 0)) errors.push(`${where}.distance must be metres > 0`);
  if (f.range !== undefined && (!num(f.range) || f.range < 0)) errors.push(`${where}.range must be metres \u2265 0`);
  if (f.amount !== undefined && (!num(f.amount) || f.amount < 0 || f.amount > 1)) errors.push(`${where}.amount must be from 0 to 1`);
}
