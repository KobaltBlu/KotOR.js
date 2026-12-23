import { sequenceDuration, type ActorClip, type ActorTrack, type MachinimaSequence } from "@engine/machinima/MachinimaSequence";
import { clipsDue } from "@engine/machinima/cameraEval";

/**
 * One run of a sequence: an optional countdown, the take itself, then a short
 * tail. Driven by real-time ticks; it calls back as it goes and knows nothing
 * of the game, so the timing is testable on its own.
 *
 * @file MachinimaSession.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export type SessionPhase = 'idle' | 'countdown' | 'playing' | 'tail' | 'done' | 'aborted';

export interface SessionHandlers {
  /** Each whole second of the countdown (5, 4, 3, 2, 1). */
  onCountdown?(secondsLeft: number): void;
  /** The take starts now (time 0). */
  onGo?(): void;
  /** Each tick of the take with its time (clamped to the duration during the tail). */
  onFrame?(t: number): void;
  /** An actor starts doing something. */
  onClip?(clip: ActorClip, track: ActorTrack): void;
  /** Finished (after the tail) or aborted. */
  onEnd?(aborted: boolean): void;
}

export interface SessionOptions {
  countdown?: number;
  tail?: number;
  /** Run what the actors do (off to see the camera alone). */
  actors?: boolean;
  /** Start part-way in (preview from the scrubber). */
  startAt?: number;
  /** Stop before the end of the sequence (an out point). What begins at this time is not in the take. */
  endAt?: number;
}

/** Longest step a single tick may take, so a hitch does not skip a chunk of the move. */
export const MAX_TICK = 0.25;

/** How far before an out point the take stops, so that a cut there does not show the next shot. */
const END_INSET = 0.0004;
/** How far before the start point a clip still counts as on it (times are kept to the millisecond). */
const CLIP_START_EPSILON = 1e-4;

export class MachinimaSession {
  phase: SessionPhase = 'idle';
  /** Seconds from the start of the sequence. */
  t = 0;
  countdownLeft = 0;
  /** Where it ends. */
  readonly duration: number;
  readonly tail: number;
  private lastWhole = 0;
  private lastClipT = -Infinity;
  private tailLeft = 0;
  private readonly runActors: boolean;

  constructor(readonly sequence: MachinimaSequence, private readonly handlers: SessionHandlers = {}, private readonly options: SessionOptions = {}) {
    const whole = sequenceDuration(sequence);
    this.duration = options.endAt !== undefined && options.endAt < whole - END_INSET ? Math.max(0, options.endAt - END_INSET) : whole;
    this.tail = Math.max(0, options.tail ?? 0);
    this.runActors = options.actors !== false;
  }

  get active(): boolean {
    return this.phase === 'countdown' || this.phase === 'playing' || this.phase === 'tail';
  }

  start(): void {
    if (this.phase !== 'idle') return;
    const countdown = Math.max(0, this.options.countdown ?? 0);
    if (countdown > 0) {
      this.phase = 'countdown';
      this.countdownLeft = countdown;
      this.lastWhole = Math.ceil(countdown);
      this.handlers.onCountdown?.(this.lastWhole);
    } else {
      this.go();
    }
  }

  private go(): void {
    this.phase = 'playing';
    this.t = Math.max(0, Math.min(this.options.startAt ?? 0, this.duration));
    // What starts before the start point has "already" run; what is exactly on it runs on the first frame.
    this.lastClipT = this.t > 0 ? this.t - CLIP_START_EPSILON : -Infinity;
    this.handlers.onGo?.();
    this.frame();
  }

  private frame(): void {
    if (this.runActors) {
      for (const { clip, track } of clipsDue(this.sequence, this.lastClipT, this.t)) this.handlers.onClip?.(clip, track);
      this.lastClipT = this.t;
    }
    this.handlers.onFrame?.(Math.min(this.t, this.duration));
  }

  tick(dt: number): void {
    if (!this.active) return;
    let step = Math.max(0, Math.min(dt, MAX_TICK));
    if (this.phase === 'countdown') {
      this.countdownLeft -= step;
      if (this.countdownLeft > 0) {
        const whole = Math.ceil(this.countdownLeft);
        if (whole < this.lastWhole) {
          this.lastWhole = whole;
          this.handlers.onCountdown?.(whole);
        }
        return;
      }
      // The take starts on the tick the countdown ends; carry the remainder in.
      step = -this.countdownLeft;
      this.countdownLeft = 0;
      this.go();
      if (step <= 0) return;
    }
    if (this.phase === 'playing') {
      this.t += step;
      if (this.t >= this.duration) {
        this.t = this.duration;
        this.frame();
        this.phase = 'tail';
        this.tailLeft = this.tail;
        if (this.tailLeft <= 0) this.finish(false);
        return;
      }
      this.frame();
      return;
    }
    if (this.phase === 'tail') {
      this.tailLeft -= step;
      this.handlers.onFrame?.(this.duration);
      if (this.tailLeft <= 0) this.finish(false);
    }
  }

  abort(): void {
    if (!this.active && this.phase !== 'idle') return;
    this.finish(true);
  }

  private finish(aborted: boolean): void {
    this.phase = aborted ? 'aborted' : 'done';
    this.handlers.onEnd?.(aborted);
  }
}
