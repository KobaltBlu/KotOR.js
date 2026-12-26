import type { Vector3 } from "@math";
import type { Area } from "@engine/module/area/Area";
import type { Creature } from "@engine/module/creature/Creature";
import { getPathPersonalSpace } from "@engine/combat/attackRange";
import { isCreatureCapsuleClear } from "@engine/pathfinding/creatureCapsuleClear";
import { probeDriveStepClear } from "@engine/pathfinding/driveStepClear";
import { GameState } from "@engine/runtime/GameState";

/**
 * Whether a party member can walk a straight line, and what is in the way if not.
 *
 * @file partyFollowLine.ts
 */

export enum FollowLine {
  Clear,
  /** The first thing in the way is a party member. */
  Party,
  /** Another creature. */
  Creature,
  /** A wall, door or object. */
  Solid,
}

export type FollowLineResult = {
  line: FollowLine;
  /** The door or object in the way, if it is one. */
  objectId?: number;
};

export type FollowLineOptions = {
  /** Slims the walker down, for squeezing along the trail. */
  slack?: number;
};

export function testFollowLine(
  area: Area | undefined,
  owner: Creature,
  from: Vector3,
  to: Vector3,
  options: FollowLineOptions = {}
): FollowLineResult {
  if(!area) return { line: FollowLine.Clear };
  const solid = probeDriveStepClear(area, from, to, {
    owner,
    personalSpace: Math.max(0.05, getPathPersonalSpace(owner) - (options.slack ?? 0)),
    softClearStartOverlap: false,
    collectHitInfo: false,
  });
  if(!solid.clear) return { line: FollowLine.Solid, objectId: solid.blockingObjectId };
  // Strangers first: with both in the way, a party member moving on wouldn't clear it.
  if(!isCreatureCapsuleClear(area, from, to, { owner, allowPartyCreatures: true }).clear){
    return { line: FollowLine.Creature };
  }
  if((GameState.PartyManager?.party?.length ?? 0) > 1
    && !isCreatureCapsuleClear(area, from, to, { owner, allowPartyCreatures: false }).clear){
    return { line: FollowLine.Party };
  }
  return { line: FollowLine.Clear };
}

/** A plain yes or no; `partyPasses` lets a line go through party members. */
export function followLineClear(
  area: Area | undefined,
  owner: Creature,
  from: Vector3,
  to: Vector3,
  options: FollowLineOptions & { partyPasses?: boolean } = {}
): boolean {
  const { line } = testFollowLine(area, owner, from, to, options);
  return line === FollowLine.Clear || (options.partyPasses === true && line === FollowLine.Party);
}
