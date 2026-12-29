import type { Creature } from "@engine/module/creature/Creature";
import { allFollowings, followersOf, followingOf } from "@engine/multiplayer/hero/followers";
import type { Following } from "@engine/multiplayer/hero/followers";
import { PartyFollowPath, partyFollowPath } from "@engine/pathfinding/PartyFollowPath";
import { GameState } from "@engine/runtime/GameState";

const guestTrails = new WeakMap<Following, PartyFollowPath>();

function guestTrail(following: Following): PartyFollowPath {
  let trail = guestTrails.get(following);
  if(!trail){
    const { leader } = following;
    trail = new PartyFollowPath(() => GameState.PartyManager.party.find((member) => followingOf(member) === following));
    trail.reset(leader.position, leader.rotation?.z ?? 0, leader.area, leader);
    guestTrails.set(following, trail);
  }
  return trail;
}

/** The trail this companion walks: the party leader's, or that of the guest they belong to. */
export function trailOf(follower: Creature): PartyFollowPath {
  const following = followingOf(follower);
  return following ? guestTrail(following) : partyFollowPath;
}

/** Which of the two places behind their leader this companion takes. A guest has one follower. */
export function trailSlotOf(follower: Creature): number {
  return followingOf(follower) ? 1 : GameState.PartyManager.party.indexOf(follower);
}

/** Once a frame, before anyone moves: whether those who follow guests have to catch up. */
export function updateGuestTrails(delta: number): void {
  for(const following of allFollowings()) guestTrail(following).update(following.leader, delta);
}

/** Notes where a guest's character went, for the one who follows them. */
export function extendGuestTrails(leader: Creature): void {
  for(const following of followersOf(leader)) guestTrail(following).processPoint(leader, leader.area);
}
