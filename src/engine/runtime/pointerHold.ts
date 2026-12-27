import { EngineMode } from "@engine/enums/engine/EngineMode";

/** How long the pointer stays away once a load screen or movie is over. */
const POINTER_RETURN_SECONDS = 0.5;

/** Keeps the mouse pointer off load screens and movies, and for half a second after them. */
export class PointerHold {
  private remaining = 0;

  /** Count a frame. Returns whether the pointer is kept off it. */
  update(delta: number, mode: EngineMode, moviePlaying: boolean): boolean {
    if(mode === EngineMode.LOADING || mode === EngineMode.MOVIE || moviePlaying){
      this.remaining = POINTER_RETURN_SECONDS;
      return true;
    }
    this.remaining = Math.max(0, this.remaining - delta);
    return this.remaining > 0;
  }
}
