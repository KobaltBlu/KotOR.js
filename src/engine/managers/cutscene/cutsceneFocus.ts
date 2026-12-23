import { mixFocus, type FocusLook } from "@engine/machinima/focus";

/**
 * Where the lens focuses in the game's own cutscenes and conversations, for
 * the Enhanced Graphics depth of field option. The game says who a shot is
 * about, never where it focuses: this keeps whoever is speaking sharp when
 * the camera shows them, and leaves everything sharp when it shows nobody
 * (a ship, a door, a view over a city).
 *
 * @file cutsceneFocus.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** Someone the shot may focus on, as the camera sees them. */
export interface FocusCandidate {
  /** Tells one candidate from another between frames. */
  id: number;
  /** Speaker and listener of the line, or anyone else who is there. */
  role: 'speaker' | 'listener' | 'other';
  /** Metres ahead of the camera, along its view. */
  distance: number;
  /** Where the head is in the picture: -1 to 1 across and up. */
  x: number;
  y: number;
  /** A hologram: it has no depth of its own, so it can only be sharp when everything is. */
  seeThrough?: boolean;
}

/** What a shot focuses on. */
export interface CutsceneSubject {
  /** Changes when the shot turns to somebody else. */
  key: string;
  distance: number;
  range: number;
}

/** Depth kept sharp around one person: the head, shoulders and hands in front. */
export const SUBJECT_RANGE = 1;
/** Two people are both kept sharp while the nearer is at least this share as far as the other. */
const PAIR_NEARNESS = 0.55;
/** How far off the picture's edge a head still counts as in it (a face cropped at the edge). */
const FRAME_EDGE = 1.05;
/** Someone who is neither speaking nor listening holds the focus only close by and near the middle. */
const OTHER_DISTANCE = 4;
const OTHER_CENTER = 0.6;

/** Seconds to pull from one person to another within a shot. */
export const FOCUS_PULL_SECONDS = 0.6;

/** The softest a cutscene background gets. */
export const CUTSCENE_FOCUS_AMOUNT = 0.225;
/**
 * The lens: how soft the background goes where the picture takes in one metre
 * from top to bottom. A real lens blurs less the farther off it focuses and
 * the wider it sees, which is what keeps a wide shot of a hall from looking
 * like a model.
 */
const LENS = 0.35;
/** Below this the blur is under a pixel or two: leave the shot sharp. */
const LEAST_AMOUNT = 0.03;

const inFrame = (c: FocusCandidate): boolean =>
  c.distance > 0.1 && Math.abs(c.x) <= FRAME_EDGE && Math.abs(c.y) <= FRAME_EDGE;

/** Who the shot is of, or null for nobody. */
export function cutsceneSubject(candidates: readonly FocusCandidate[]): CutsceneSubject | null {
  const seen = candidates.filter(inFrame);
  if (seen.some((c) => c.seeThrough)) return null;
  const speaker = seen.find((c) => c.role === 'speaker');
  const listener = seen.find((c) => c.role === 'listener');
  if (speaker && listener && speaker.id !== listener.id) {
    const near = Math.min(speaker.distance, listener.distance), far = Math.max(speaker.distance, listener.distance);
    // Side by side both are the subject. Over a shoulder only the speaker is.
    if (near >= far * PAIR_NEARNESS) {
      const ids = [speaker.id, listener.id].sort((a, b) => a - b);
      return { key: ids.join('+'), distance: (near + far) / 2, range: far - near + SUBJECT_RANGE };
    }
  }
  const one = speaker ?? listener ?? seen
    .filter((c) => c.role === 'other' && c.distance <= OTHER_DISTANCE && Math.abs(c.x) <= OTHER_CENTER && Math.abs(c.y) <= OTHER_CENTER)
    .sort((a, b) => a.distance - b.distance)[0];
  return one ? { key: String(one.id), distance: one.distance, range: SUBJECT_RANGE } : null;
}

/** How soft the rest goes when focused at `distance`. `fov` is the camera's vertical angle in degrees. */
export function cutsceneFocusAmount(distance: number, fov: number): number {
  const height = 2 * Math.max(0.1, distance) * Math.tan((Math.max(1, Math.min(170, fov)) * Math.PI) / 360);
  const amount = Math.min(CUTSCENE_FOCUS_AMOUNT, LENS / height);
  return amount < LEAST_AMOUNT ? 0 : amount;
}

const ALL_SHARP: Readonly<FocusLook> = Object.freeze({ distance: 10, range: SUBJECT_RANGE, amount: 0 });

/** Follows the subject from frame to frame: cuts with the camera, pulls when a shot turns to somebody else. */
export class CutsceneFocusPull {
  private key: string | null = null;
  private from: FocusLook = ALL_SHARP;
  private shown: FocusLook = ALL_SHARP;
  private start = 0;
  private active = false;

  /** The next frame starts afresh (the cutscene ended). */
  reset(): void {
    this.active = false;
  }

  /** `now` in seconds. `cut`: the camera jumped since the last frame. */
  update(subject: CutsceneSubject | null, fov: number, now: number, cut: boolean): FocusLook {
    const to: FocusLook = subject
      ? { distance: subject.distance, range: subject.range, amount: cutsceneFocusAmount(subject.distance, fov) }
      : ALL_SHARP;
    const key = subject?.key ?? null;
    if (cut || !this.active) {
      this.start = -Infinity;
    } else if (key !== this.key) {
      this.from = this.shown;
      this.start = now;
    }
    this.active = true;
    this.key = key;
    const u = Math.min(1, Math.max(0, (now - this.start) / FOCUS_PULL_SECONDS));
    return this.shown = mixFocus(this.from, to, u * u * (3 - 2 * u));
  }
}
