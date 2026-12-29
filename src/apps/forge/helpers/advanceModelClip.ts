/** How close to its end a clip is posed: at the end itself a looping clip is back at its start. */
const END_GAP = 1e-4;

/** The parts of a playing clip's state the model viewer drives. */
export interface ModelClipState {
  elapsed: number;
  speed?: number;
}

export interface ModelClipPlayback {
  /** The clip's length in seconds. */
  length: number;
  paused: boolean;
  looping: boolean;
}

/** Whether the clip has nothing left to play. */
export function isModelClipAtEnd(elapsed: number, length: number): boolean {
  return elapsed >= length - END_GAP;
}

/**
 * Move the model viewer's clip on by `delta` with `update`, which poses the
 * model. The clip always plays as a looping one, since the model drops others
 * once they end; a clip that shouldn't loop is held on its last frame here.
 *
 * @returns true when the clip has just played to its end and should stop
 */
export function advanceModelClip(state: ModelClipState, delta: number, playback: ModelClipPlayback, update: (delta: number) => void): boolean {
  const { length, paused, looping } = playback;
  const speed = state.speed ?? 1;
  const ends = !paused && !looping && state.elapsed + delta * speed >= length;
  if (!paused && !ends) {
    update(delta);
    return false;
  }

  // The rest of the model (effects, emitters) still moves while the clip is held.
  const shown = ends ? length : state.elapsed;
  const posed = Math.max(0, Math.min(shown, length - END_GAP));
  if (ends && delta > 0 && posed > state.elapsed) {
    state.speed = (posed - state.elapsed) / delta;
  } else {
    state.elapsed = posed;
    state.speed = 0;
  }
  update(delta);
  state.elapsed = shown;
  state.speed = speed;
  return ends;
}
