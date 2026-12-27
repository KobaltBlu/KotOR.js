/** Room for uneven frames and late messages before a guest counts as too fast. */
const SPEED_SLACK = 1.35;
/** Close enough to the reported place to stop. */
const ARRIVED = 0.03;
/** A guest further off than this, for this long, is put back where the host has them. */
const CORRECT_DISTANCE = 0.75;
const CORRECT_AFTER = 0.5;

export interface ReportedMove {
  input: number;
  x: number;
  y: number;
  z: number;
  facing: number;
  moving: boolean;
  /** How it looks on the guest's own screen. */
  pose: number;
  pace: number;
}

export interface WalkStep {
  dx: number;
  dy: number;
}

/**
 * On the host: walks a guest's creature to where the guest says it is, no
 * faster than it can run. The caller takes the step through the host's own
 * collision, so a guest can't pass through walls or closed doors.
 */
export class RemoteWalk {
  latest?: ReportedMove;
  #offFor = 0;

  report(move: ReportedMove): void {
    if(!this.latest || move.input > this.latest.input) this.latest = move;
  }

  /** Forget the last report: the host has moved the creature itself. */
  clear(): void {
    this.latest = undefined;
    this.#offFor = 0;
  }

  step(position: { x: number; y: number }, maxSpeed: number, delta: number): WalkStep | undefined {
    if(!this.latest) return undefined;
    const dx = this.latest.x - position.x;
    const dy = this.latest.y - position.y;
    const distance = Math.hypot(dx, dy);
    if(distance < ARRIVED) return undefined;
    const part = Math.min(1, (maxSpeed * SPEED_SLACK * delta) / distance);
    return { dx: dx * part, dy: dy * part };
  }

  /** Call after the step. True once the guest has to be told their real place. */
  needsCorrection(position: { x: number; y: number }, delta: number): boolean {
    if(!this.latest) return false;
    if(Math.hypot(this.latest.x - position.x, this.latest.y - position.y) < CORRECT_DISTANCE){
      this.#offFor = 0;
      return false;
    }
    this.#offFor += delta;
    if(this.#offFor < CORRECT_AFTER) return false;
    this.#offFor = 0;
    return true;
  }
}
