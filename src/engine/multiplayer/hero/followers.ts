import type { Creature } from "@engine/module/creature/Creature";

/** One character walking behind a guest. A new one is made whenever they change places, so nothing of the old walk is left in it. */
export interface Following {
  readonly leader: Creature;
}

const followers = new Map<number, Following>();

/** Host: the characters guests have but are not playing right now, each with the one its guest plays. */
export function setFollowers(leaders: ReadonlyMap<number, Creature>): void {
  for(const id of [...followers.keys()]) if(!leaders.has(id)) followers.delete(id);
  for(const [id, leader] of leaders) if(followers.get(id)?.leader !== leader) followers.set(id, { leader });
}

export function followingOf(creature: { id: number } | undefined): Following | undefined {
  return creature && followers.size ? followers.get(creature.id) : undefined;
}

/** Everyone who follows a guest right now. */
export function allFollowings(): Iterable<Following> {
  return followers.values();
}

/** Whom this one follows in place of the party's leader; undefined for everyone who isn't a guest's. */
export function guestLeaderOf(creature: { id: number } | undefined): Creature | undefined {
  return followingOf(creature)?.leader;
}

/** Those who walk behind this creature because its guest has them too. */
export function followersOf(leader: Creature): Following[] {
  return followers.size ? [...followers.values()].filter((f) => f.leader === leader) : [];
}
