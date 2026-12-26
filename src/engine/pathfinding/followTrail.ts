import type { Creature } from "@engine/module/creature/Creature";
import { followersOf, followingOf } from "@engine/multiplayer/hero/followers";
import type { Following } from "@engine/multiplayer/hero/followers";
import { PartyFollowPath, partyFollowPath } from "@engine/pathfinding/PartyFollowPath";
import { GameState } from "@engine/runtime/GameState";

const guestTrails = new WeakMap<Following, PartyFollowPath>();

function guestTrail(following: Following): PartyFollowPath {
  let trail = guestTrails.get(following);
  if(!trail){
    trail = new PartyFollowPath();
    trail.reset(following.leader.position, following.leader.rotation?.z ?? 0);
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
export function trailSlotOf(follower: Creature): 1 | 2 {
  if(followingOf(follower)) return 1;
  return GameState.PartyManager?.party?.indexOf?.(follower) === 2 ? 2 : 1;
}

/** Notes where a guest's character went, for the one who follows them. */
export function extendGuestTrails(leader: Creature): void {
  for(const following of followersOf(leader)) guestTrail(following).processPoint(leader, leader.area);
}
