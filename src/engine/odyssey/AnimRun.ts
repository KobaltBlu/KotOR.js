import type { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import type { OdysseyController } from "@engine/odyssey/controllers/OdysseyController";
import { AuroraAnimationFlag } from "@core/enums/animation/AuroraAnimationFlag";
import type { OdysseyModelAnimationManagerState } from "@core/enums/odyssey/OdysseyModelAnimationManagerState";
import type { BoundAnimation } from "@engine/odyssey/BoundAnimation";

/**
 * Max concurrent AnimRuns per model (intentional JS stack cap).
 */
export const ANIM_RUN_STACK_CAP = 8;

/**
 * Blend steps per second. A clip coming in is mixed into the pose the model
 * has at each step, so the mixing adds up and the change is mostly done well
 * before the transition time ends. Fixed here, so that it takes equally long
 * at any frame rate.
 */
export const ANIM_BLEND_RATE = 60;

/**
 * How much of the pose underneath is left after a clip's weight rises from
 * `from` to `to` over a `transition` in seconds.
 */
export function blendRemaining(from: number, to: number, transition: number): number {
  const steps = transition * ANIM_BLEND_RATE;
  if(to >= 1 || !(steps > 0)) return 0;
  const start = from * steps, end = to * steps;
  let left = 1;
  for(let k = Math.floor(start); k < end; k++){
    const part = Math.min(k + 1, end) - Math.max(k, start);
    if(part > 0) left *= Math.pow(Math.max(0, 1 - (k + 1) / steps), part);
  }
  return left;
}

/** Fallback when MDL transition is 0 but a base replace needs a crossfade. */
export const ANIM_RUN_DEFAULT_TRANSITION = 0;

/**
 * One clip instance on a model's animation stack: animation, speed, flags,
 * timing, blend weight, transition, and fade/done state.
 *
 * Frame cursors are per-run playback state, never stored on shared
 * OdysseyController assets. Prefer BoundAnimation Int32Array cursors when
 * bound; otherwise a Map keyed by controller.
 */
export interface AnimRun {
  animation: OdysseyModelAnimation;
  /** Compatibility playback state (elapsed, loop, speed, events, 2DA row). */
  state: OdysseyModelAnimationManagerState;
  flags: number;
  /** Blend weight 0→1 (fade in/out). */
  weight: number;
  /** Seconds for weight ramp; from MDL `transition`. */
  transition: number;
  /** Share of the pose underneath still showing since this run was last posed. */
  left: number;
  /** Weight ramping down after finish / stop. */
  fadingOut: boolean;
  /** Pending removal after fade or fire-forget. */
  done: boolean;
  /**
   * Deferred start (flags & QUEUE). Frozen until promote clears QUEUE.
   */
  queued: boolean;
  /**
   * Per-controller keyframe cursors for this run only.
   * Lazy-allocated on first sample. Prefer frameCursorArray when bound.
   */
  frameCursors?: Map<OdysseyController, number>;
  /**
   * BoundAnimation Int32Array cursors, indexed by BoundController.cursorIndex.
   * When set, preferred over frameCursors Map.
   */
  frameCursorArray?: Int32Array;
  /** BoundAnimation used to size/index frameCursorArray. */
  boundAnimation?: BoundAnimation;
}

export function isOverlayRun(run: AnimRun): boolean {
  return (
    !!(run.flags & AuroraAnimationFlag.OVERLAY_SLOT) ||
    !!(run.flags & AuroraAnimationFlag.ADDITIVE_GESTURE)
  );
}

export function isAdditiveRun(run: AnimRun): boolean {
  return !!(run.flags & AuroraAnimationFlag.ADDITIVE_GESTURE);
}

export function isLoopingRun(run: AnimRun): boolean {
  return !!(run.flags & AuroraAnimationFlag.LOOPING) || !!run.state.loop;
}

export function isQueuedRun(run: AnimRun): boolean {
  return run.queued || !!(run.flags & AuroraAnimationFlag.QUEUE);
}

/** Clear keyframe cursors after an explicit elapsed seek/reset/reuse. */
export function invalidateAnimRunFrameCursors(run: AnimRun): void {
  if(run.frameCursors){
    run.frameCursors.clear();
  }
  if(run.frameCursorArray){
    run.frameCursorArray.fill(0);
  }
}

export function createAnimRun(
  animation: OdysseyModelAnimation,
  flags: number = 0,
  state?: Partial<OdysseyModelAnimationManagerState>
): AnimRun {
  const transition =
    animation && animation.transition > 0
      ? animation.transition
      : ANIM_RUN_DEFAULT_TRANSITION;
  const queued = !!(flags & AuroraAnimationFlag.QUEUE);
  // Queued runs stay at weight 0 until promoted (not posed while queued).
  const immediate = !queued && !(transition > 0);
  return {
    animation,
    state: {
      loop: !!(flags & AuroraAnimationFlag.LOOPING) || !!state?.loop,
      cFrame: state?.cFrame ?? 0,
      elapsed: state?.elapsed ?? 0,
      elapsedCount: state?.elapsedCount ?? 0,
      lastTime: state?.lastTime ?? 0,
      delta: state?.delta ?? 0,
      lastEvent: state?.lastEvent ?? -1,
      events: state?.events ? state.events.slice() : [],
      animation: state?.animation,
      speed: typeof state?.speed === "number" ? state.speed : 1,
    },
    flags,
    weight: immediate ? 1 : 0,
    transition,
    left: 1,
    fadingOut: false,
    done: false,
    queued,
  };
}
