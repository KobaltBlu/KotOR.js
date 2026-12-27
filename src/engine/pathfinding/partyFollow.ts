import { Vector3 } from "@math";

/**
 * What the party follow code remembers about each party slot, shared by the
 * leader's trail, the follow state machine and the push.
 *
 * @file partyFollow.ts
 */

/** Passes of the state machine without progress before a follower starts over. */
export const FOLLOW_STUCK_ITERATIONS = 50;
/** The trail needs more points than this before anyone sets off along it. */
export const FOLLOW_RING_WARM_COUNT = 4;
/** After a leader change a follower waits until the leader is this far away (squared). */
export const FOLLOW_HOLD_DIST_SQ = 49.0;
/** Share of the frame's distance spent on getting onto the trail or its side spot. */
export const FOLLOW_JOIN_RATE = 0.7;
/** How long a follower walks in the leader's tracks before it spreads to its side (seconds). */
export const FOLLOW_SPREAD_DELAY = 3.0;
/** How far ahead the side line has to be free before a follower spreads (world units). */
export const FOLLOW_SPREAD_CLEAR = 5.0;
/** A follower covers this share of the way to its spot each frame. */
export const FOLLOW_CATCH_UP = 0.5;
/** Slower than this share of its run speed a follower walks. */
export const FOLLOW_WALK_SHARE = 0.6;

/** What a follower is doing. */
export enum PartyFollowState {
  /** Start over from where the follower stands. */
  Reset = -1,
  /** Needs an ordinary walk to get back to the trail. */
  FindPath = 0,
  /** Walking beside the trail, in formation. */
  Offset = 1,
  /** Heading for its point on the trail. */
  MovingToPath = 2,
  /** Walking in the leader's tracks. */
  FollowingPath = 3,
  /** Spreading from the trail to its side spot. */
  MovingToOffset = 4,
  /** Waiting for a trail to follow. */
  WaitingForPath = 5,
  /** Waiting for the leader to move on, then on beside the trail. */
  OffsetWaitDest = 6,
  /** Waiting for the leader to move on, then on along the trail. */
  PathWaitDest = 7,
  /** Something stands in the way: take the next free trail point. */
  Teleport = 10,
}

export type PartyFollowMember = {
  state: PartyFollowState;
  /** Where the member is on the trail, and the trail point it is heading for. */
  cursor: Vector3;
  cursorIndex: number;
  /** Where on the trail it should end up, and the trail point after it. */
  goal: Vector3;
  goalIndex: number;
  /** The spot it is walking to, a step ahead of the creature. */
  sample: Vector3;
  /** Take the spot from where the creature stands before the next step. */
  resample: boolean;
  /** Passes of the state machine since it last got anywhere. */
  stuckCounter: number;
  /** Its own speed (world units a second), smoothed. */
  speed: number;
  /** Seconds spent in the leader's tracks. */
  trailTime: number;
  /** The way it last faced along the trail. */
  heading: Vector3;
  /** Set when the leader changes: stay put until the new leader is well away. */
  hold: boolean;
  /** Where the last step left the creature. */
  leftAt: Vector3;
  /** Seconds until a door or object that stays in the way is reported again. */
  blockedTimer: number;
  /** Id of what was last reported to be in the way. */
  blockedBy: number | undefined;
};

export function createFollowMember(): PartyFollowMember {
  return {
    state: PartyFollowState.Reset,
    cursor: new Vector3(),
    cursorIndex: 0,
    goal: new Vector3(),
    goalIndex: 0,
    sample: new Vector3(),
    resample: true,
    stuckCounter: 0,
    speed: 0,
    trailTime: 0,
    heading: new Vector3(),
    hold: false,
    leftAt: new Vector3(),
    blockedTimer: 0,
    blockedBy: undefined,
  };
}
