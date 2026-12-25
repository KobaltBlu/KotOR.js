import type { Creature } from "@engine/module/creature/Creature";
import { FollowerCamera } from "@engine/render/FollowerCamera";

/** How much of the way the view turns in a second. */
const TURN_SPEED = 3;
/** Metres in one frame; less than this is standing still. */
const STEP = 0.002;
const LONGEST_FRAME = 0.1;
/** Seconds a hero who was just moved here may still turn around. */
const SETTLE_TIME = 1;
/** Radians that are not worth turning for. */
const ALIGNED = 0.02;

/**
 * Keeps a player who has nobody to play looking the way the hero they watch is
 * going. They can look around while that hero stands still.
 */
export class WatchingEye {
  #watched?: Creature;
  #at = { x: 0, y: 0 };
  #time = 0;
  #settlesAt = 0;
  #isTurning = false;

  update(watched: Creature | undefined, now: number): void {
    if(watched !== this.#watched) this.#settlesAt = now + SETTLE_TIME;
    const isSettling = now < this.#settlesAt;
    const passed = Math.min(now - this.#time, LONGEST_FRAME);
    this.#watched = watched;
    this.#time = now;
    if(!watched) return;
    const { x, y } = watched.position;
    const isWalking = Math.hypot(x - this.#at.x, y - this.#at.y) > STEP;
    this.#at = { x, y };
    this.#isTurning ||= isWalking;
    if(!isSettling && !this.#isTurning) return;
    const turn = FollowerCamera.shortestAngleDiff(FollowerCamera.facing, FollowerCamera.behindFacing(watched));
    this.#isTurning &&= isWalking || Math.abs(turn) > ALIGNED;
    FollowerCamera.facing += isSettling ? turn : turn * Math.min(1, passed * TURN_SPEED);
  }
}
