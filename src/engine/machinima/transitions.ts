import type { CameraShot, MachinimaSequence, Vec3Tuple } from "@engine/machinima/MachinimaSequence";
import { isGameShot, shotAt, shotRanges, type ShotRange } from "@engine/machinima/sequenceShots";

/**
 * How one shot gives way to the next. A transition belongs to the shot that
 * comes in and starts where it does, on the cut, while the shot before it
 * carries on underneath: nothing on the timeline moves to make room for it.
 * It lasts no longer than its shot. The first shot has none to come from, so
 * one it may have waits unused.
 *
 * @file transitions.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/**
 * `dip` fades through a colour, `push` slides both shots along, `blur` goes
 * through a blur. The others uncover the new shot: a `wipe` from one side, a
 * `clock` around the middle, an `iris` out from it.
 */
export type TransitionType = 'dissolve' | 'dip' | 'wipe' | 'push' | 'clock' | 'iris' | 'blur';
export const TRANSITION_TYPES: readonly TransitionType[] = ['dissolve', 'dip', 'wipe', 'push', 'clock', 'iris', 'blur'];
/** Those with an edge between the shots, which can be soft. */
const WITH_EDGE: readonly TransitionType[] = ['wipe', 'clock', 'iris'];
export type TransitionSide = 'left' | 'right' | 'top' | 'bottom';
export const TRANSITION_SIDES: readonly TransitionSide[] = ['left', 'right', 'top', 'bottom'];

export interface ShotTransition {
  type: TransitionType;
  /** Seconds. */
  length: number;
  /** The colour of a dip (0-1 RGB, default black). */
  color?: Vec3Tuple;
  /** The side a wipe or push brings the new shot in from (default: a wipe from the left, a push from the right). */
  from?: TransitionSide;
  /** A clock goes anticlockwise; an iris closes on the old shot instead of opening on the new one. */
  reverse?: boolean;
  /** How soft the edge of a wipe, clock or iris is, from 0 to 1 (default 0.02). */
  softness?: number;
}

export const TRANSITION_SECONDS = 1;
export const MIN_TRANSITION_SECONDS = 0.1;
export const TRANSITION_SOFTNESS = 0.02;

export function hasEdge(type: TransitionType): boolean {
  return WITH_EDGE.includes(type);
}

export function newTransition(type: TransitionType, length: number = TRANSITION_SECONDS): ShotTransition {
  return { type, length };
}

export function transitionSide(transition: ShotTransition): TransitionSide {
  return transition.from ?? (transition.type === 'push' ? 'right' : 'left');
}

/** What a transition is called in the studio. */
export function transitionName(transition: Pick<ShotTransition, 'type' | 'color'>): string {
  switch (transition.type) {
    case 'dissolve': return 'Dissolve';
    case 'wipe': return 'Wipe';
    case 'push': return 'Push';
    case 'clock': return 'Clock';
    case 'iris': return 'Iris';
    case 'blur': return 'Blur';
    case 'dip': {
      const [r, g, b] = transition.color ?? [0, 0, 0];
      return r + g + b < 0.05 ? 'Dip to black' : r + g + b > 2.95 ? 'Dip to white' : 'Dip to a colour';
    }
  }
}

/** The transition into a shot that has one before it, no longer than the shot. */
export function transitionInto(range: ShotRange | undefined): ShotTransition | undefined {
  const own = range?.shot.transition;
  if (!own || !range.index) return undefined;
  return own.length > range.shot.length ? { ...own, length: range.shot.length } : own;
}

/** Give a shot's transition another length, no longer than the shot. */
export function setTransitionLength(shot: CameraShot, seconds: number): void {
  if (!shot.transition || !Number.isFinite(seconds)) return;
  const most = Math.max(MIN_TRANSITION_SECONDS, shot.length);
  shot.transition.length = Math.round(Math.max(MIN_TRANSITION_SECONDS, Math.min(most, seconds)) * 1000) / 1000;
}

/** A shot, `into` it by so many seconds: past its length while it carries on under the next. */
export interface ShotView { range: ShotRange; into: number }

/** What the picture is made of at one time. */
export interface ShotViews {
  /** The shot the camera films. In the first half of a dip, or of a blur between two shots of the game's, that is still the old one. */
  main: ShotView;
  /** The old shot, when both show at once. */
  under?: ShotView;
  /** The transition on now, and how far along it is (0 to 1). */
  transition?: ShotTransition;
  progress: number;
}

const canFilm = (shot: CameraShot): boolean => isGameShot(shot) || shot.keys.length > 0;
const smooth = (u: number): number => u * u * (3 - 2 * u);

/** Why the transition into a shot shows as a plain cut, if it does. */
export function transitionProblem(ranges: readonly ShotRange[], range: ShotRange): string | undefined {
  const transition = range.shot.transition;
  if (!transition) return undefined;
  const old = ranges[range.index - 1];
  if (!old) return 'The first shot has none to come from, so this waits until another goes before it.';
  if (!canFilm(old.shot)) return 'The shot before has no camera keys, so this shows as a cut.';
  if (transition.type !== 'dip' && transition.type !== 'blur' && isGameShot(old.shot) && isGameShot(range.shot)) return 'The game has one camera, so between two of its shots this shows as a cut. A dip or a blur works.';
  return undefined;
}

export function shotViews(sequence: Pick<MachinimaSequence, 'tracks'> | null | undefined, t: number): ShotViews | null {
  const ranges = shotRanges(sequence);
  const range = shotAt(ranges, t);
  if (!range) return null;
  const main: ShotView = { range, into: t - range.start };
  const transition = transitionInto(range);
  const old = ranges[range.index - 1];
  if (!transition || main.into < -1e-8 || main.into >= transition.length || !canFilm(old.shot)) return { main, progress: 0 };
  const under: ShotView = { range: old, into: t - old.start };
  const u = Math.max(0, main.into / transition.length);
  const oneCamera = isGameShot(range.shot) && isGameShot(old.shot);
  if (transition.type === 'dip' || (transition.type === 'blur' && oneCamera)) return { main: u < 0.5 ? under : main, transition, progress: u };
  // The game has one camera, so between two of its shots there is nothing to show.
  if (oneCamera) return { main, progress: 0 };
  return { main, under, transition, progress: transition.type === 'push' ? smooth(u) : u };
}

/** Problems with a transition from a file, each starting with `where`. */
export function checkTransition(input: unknown, where: string, errors: string[]): void {
  if (!input || typeof input !== 'object' || Array.isArray(input)) { errors.push(`${where} must be an object`); return; }
  const { type, length, color, from, reverse, softness } = input as Record<string, unknown>;
  if (!TRANSITION_TYPES.includes(type as TransitionType)) errors.push(`${where}.type must be one of ${TRANSITION_TYPES.join(', ')}`);
  if (typeof length !== 'number' || !Number.isFinite(length) || length <= 0) errors.push(`${where}.length must be seconds > 0`);
  if (color !== undefined && !(Array.isArray(color) && color.length === 3 && color.every((c) => typeof c === 'number' && c >= 0 && c <= 1))) errors.push(`${where}.color must be [r, g, b], each from 0 to 1`);
  if (from !== undefined && !TRANSITION_SIDES.includes(from as TransitionSide)) errors.push(`${where}.from must be one of ${TRANSITION_SIDES.join(', ')}`);
  if (reverse !== undefined && typeof reverse !== 'boolean') errors.push(`${where}.reverse must be true or false`);
  if (softness !== undefined && !(typeof softness === 'number' && softness >= 0 && softness <= 1)) errors.push(`${where}.softness must be from 0 to 1`);
}
