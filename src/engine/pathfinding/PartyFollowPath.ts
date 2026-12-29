import { Vector3 } from "@math";
import type { Area } from "@engine/module/area/Area";
import type { Creature } from "@engine/module/creature/Creature";
import { ActionType } from "@core/enums/actions/ActionType";
import { findOpenWalkLocation } from "@engine/pathfinding/openWalkLocation";
import { followLineClear } from "@engine/pathfinding/partyFollowLine";
import {
  createFollowMember,
  PartyFollowState,
  type PartyFollowMember,
} from "@engine/pathfinding/partyFollow";
import { GameState } from "@engine/runtime/GameState";
import { Utility } from "@core/utility/Utility";

/**
 * The leader's trail: a ring of the points the leader walked over, and where
 * each follower is and should be along it.
 *
 * Bearings are in radians, the same way round as a creature's rotation.z.
 */

export const FOLLOW_RING_SIZE = 100;
/** A new point needs this much distance to the last one (squared), unless the line to it broke. */
const MIN_POINT_DIST_SQ = 0.25;
/** Follow distance when ranges.2da has none. */
const DEFAULT_FOLLOW_RANGE = 5.0;
/** The first follower keeps this much closer than the follow distance, the second as much further. */
const SLOT_STAGGER = 1.0;
/** Goals are taken from the trail again once the last follower is this far behind (squared). */
export const FOLLOW_GOAL_DIST_SQ = 49.0;
/** The trail is smoothed while every follower moves at least this fast. */
const SMOOTH_MIN_SPEED = 0.1;
/** Points of a smoothed trail are at most this far apart. */
const SMOOTH_SPACING = 1.0;
/** How far behind the leader a fresh trail starts, and how far a safe spot may be from there. */
const SEED_SPACING = 1.5;
const SEED_RADIUS = 2.0;
/** A leader that moved faster than this between two frames was placed, not walking. */
const LEADER_MAX_SPEED = 25;
/** Formation when the party manager has none. */
const DEFAULT_FORMATION_SLOT1 = { x: 1.5, y: -0.7 };
const DEFAULT_FORMATION_SLOT2 = { x: -1.5, y: 0.8 };

export type FollowPathPoint = {
  x: number;
  y: number;
  z: number;
  bearing: number;
};

const nextIndex = (i: number): number => i < FOLLOW_RING_SIZE - 1 ? i + 1 : 0;
const prevIndex = (i: number): number => i > 0 ? i - 1 : FOLLOW_RING_SIZE - 1;

const distSq = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number => {
  const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
  return dx * dx + dy * dy + dz * dz;
};

export class PartyFollowPath {
  readonly points: FollowPathPoint[] = Array.from({ length: FOLLOW_RING_SIZE }, () => ({ x: 0, y: 0, z: 0, bearing: 0 }));
  /** Next slot to write. */
  writeHead = 0;
  /** Points in use, at most FOLLOW_RING_SIZE. */
  count = 0;
  /** Follow data of each party slot; slot 0 is the leader's and unused. */
  readonly members: PartyFollowMember[] = [createFollowMember(), createFollowMember(), createFollowMember()];
  /** How fast the leader is walking (world units a second). */
  leaderSpeed = 0;

  private readonly lastClear = new Vector3();
  private readonly leaderPos = new Vector3();
  private leaderSeen: Creature | undefined;
  private leaderDelta = 0;
  private readonly _a = new Vector3();
  private readonly _b = new Vector3();

  /**
   * @param guestFollower - Multiplayer: the one who walks this trail, when it is a guest's and not the party's
   */
  constructor(private readonly guestFollower?: () => Creature | undefined){}

  /** Whoever follows in this slot. */
  private followerIn(slot: number): Creature | undefined {
    if(this.guestFollower) return slot === 1 ? this.guestFollower() : undefined;
    return GameState.PartyManager?.party?.[slot];
  }

  /**
   * Start a new trail at the leader. With an area, two safe points behind the
   * leader come first, so followers have somewhere to go straight away.
   */
  reset(leaderPos?: Vector3, bearing: number = 0, area?: Area, leader?: Creature){
    this.writeHead = 0;
    this.count = 0;
    for(const p of this.points){
      p.x = leaderPos?.x ?? 0;
      p.y = leaderPos?.y ?? 0;
      p.z = leaderPos?.z ?? 0;
      p.bearing = bearing;
    }
    for(const member of this.members){
      Object.assign(member, createFollowMember());
      if(leaderPos){
        member.cursor.copy(leaderPos);
        member.goal.copy(leaderPos);
      }
    }
    if(!leaderPos) return;
    if(area && leader){
      for(const back of [SEED_SPACING, 2 * SEED_SPACING]){
        this._a.set(
          leaderPos.x + Math.sin(bearing) * back,
          leaderPos.y - Math.cos(bearing) * back,
          leaderPos.z
        );
        if(findOpenWalkLocation(area, this._a, this._b, { radius: SEED_RADIUS, owner: leader })){
          this.pushPoint(this._b.x, this._b.y, this._b.z, bearing);
        }
      }
    }
    this.pushPoint(leaderPos.x, leaderPos.y, leaderPos.z, bearing);
    this.lastClear.copy(leaderPos);
  }

  /** The follow data of a party slot, for slots that follow. */
  member(partyIndex: number): PartyFollowMember | undefined {
    return partyIndex === 1 || partyIndex === 2 ? this.members[partyIndex] : undefined;
  }

  /** Have a slot start over: its orders were cleared or someone new took it. */
  resetMember(partyIndex: number){
    const member = this.member(partyIndex);
    if(member) member.state = PartyFollowState.Reset;
  }

  /** The leader changed: everyone starts over and lets the new leader get away first. */
  leaderChanged(){
    for(let slot = 1; slot <= 2; slot++){
      this.members[slot].state = PartyFollowState.Reset;
      this.members[slot].hold = true;
    }
  }

  /** Follow distance from ranges.2da: row 14 for close, 15 for far. */
  getFollowRange(): number {
    const ranges = GameState.SWRuleSet?.ranges;
    const followState = (GameState.PartyManager?.FollowState ?? 0) | 0;
    const rowIndex = followState === 1 ? 15 : 14;
    const row = ranges?.[rowIndex] ?? ranges?.[14] ?? ranges?.[15];
    const n = row?.primaryRange;
    return typeof n === 'number' && n > 0 ? n : DEFAULT_FOLLOW_RANGE;
  }

  /** How far back on the trail a slot follows. */
  getSlotFollowDistance(partyIndex: number): number {
    const range = this.getFollowRange();
    return partyIndex === 2 ? range + SLOT_STAGGER : range - SLOT_STAGGER;
  }

  private pushPoint(x: number, y: number, z: number, bearing: number){
    const p = this.points[this.writeHead];
    p.x = x; p.y = y; p.z = z; p.bearing = bearing;
    this.writeHead = nextIndex(this.writeHead);
    if(this.count < FOLLOW_RING_SIZE) this.count++;
  }

  /** The newest point of the trail. */
  newest(): FollowPathPoint {
    return this.points[prevIndex(this.writeHead)];
  }

  /**
   * Record the leader's position, if it moved far enough or the straight line
   * from the last point broke. Party members don't break a line.
   */
  processPoint(leader: Creature, area: Area | undefined): void {
    if(!leader) return;
    const point = leader.position;
    const bearing = leader.rotation?.z ?? 0;
    if(this.count === 0){
      this.pushPoint(point.x, point.y, point.z, bearing);
      this.lastClear.copy(point);
      return;
    }

    const last = this.newest();
    this._a.set(last.x, last.y, last.z);
    const moved = distSq(point, last);
    const clear = !area || followLineClear(area, leader, this._a, point, { partyPasses: true });
    if(!clear){
      this.pushPoint(this.lastClear.x, this.lastClear.y, this.lastClear.z, bearing);
    }
    this.lastClear.copy(point);
    if(moved < MIN_POINT_DIST_SQ && clear) return;

    this.pushPoint(point.x, point.y, point.z, bearing);
    if(this.count < 3) return;
    if(this.shouldSmooth(leader)) this.smoothFollowPath(area, leader);

    // Someone with other orders keeps up on the trail, ready to fall in again.
    for(let slot = 1; slot <= 2; slot++){
      const creature = this.followerIn(slot);
      if(!creature || hasFollowOrder(creature)) continue;
      this.members[slot].cursor.copy(this.members[slot].goal);
      this.members[slot].cursorIndex = this.members[slot].goalIndex;
    }
  }

  private shouldSmooth(leader: Creature): boolean {
    const partyCount = this.guestFollower ? 2 : Math.min(GameState.PartyManager?.party?.length ?? 0, 3);
    if(partyCount < 2) return false;
    if(distSq(this.members[this.furthestSlot()].cursor, leader.position) >= FOLLOW_GOAL_DIST_SQ) return true;
    for(let slot = 1; slot < partyCount; slot++){
      if(this.members[slot].speed < SMOOTH_MIN_SPEED) return false;
    }
    return true;
  }

  /** How far along the ring a slot is, the newest point highest; -1 when nobody is in it. */
  private slotProgress(slot: number): number {
    if(!this.followerIn(slot)) return -1;
    const index = this.members[slot].cursorIndex;
    return index < this.writeHead ? index + FOLLOW_RING_SIZE : index;
  }

  /** The slot whose place on the trail is nearest the leader. */
  closestSlot(): number {
    return this.slotProgress(1) <= this.slotProgress(2) ? 2 : 1;
  }

  /** The slot whose place on the trail is furthest behind the leader. */
  furthestSlot(): number {
    const second = this.slotProgress(2);
    return second >= 0 && second < this.slotProgress(1) ? 2 : 1;
  }

  /**
   * Once a frame: note the leader's speed, and take new goals from the trail
   * once the last follower has fallen far enough behind. Until then everyone
   * stays put, so small steps of the leader don't set the party off.
   */
  update(leader: Creature | undefined, delta: number): void {
    if(!leader){
      this.leaderSeen = undefined;
      this.leaderSpeed = 0;
      return;
    }
    if(this.leaderSeen === leader && this.leaderDelta > 0){
      const speed = Utility.Distance2D(leader.position, this.leaderPos) / this.leaderDelta;
      this.leaderSpeed = speed <= LEADER_MAX_SPEED ? speed : 0;
    }else{
      this.leaderSpeed = 0;
    }
    this.leaderSeen = leader;
    this.leaderPos.copy(leader.position);
    this.leaderDelta = delta;

    if(this.count < 3 || !this.followerIn(1)) return;
    if(distSq(this.members[this.furthestSlot()].cursor, leader.position) < FOLLOW_GOAL_DIST_SQ) return;
    if(!this.turnRound()) this.recalculateFollowPoints();
  }

  /**
   * The leader came back past the party: followers fall in where they are
   * needed instead of walking the whole loop, and swap sides.
   */
  private turnRound(): boolean {
    const heading = this.members[this.closestSlot()].heading;
    const bearing = this.newest().bearing;
    if(-Math.sin(bearing) * heading.x + Math.cos(bearing) * heading.y >= 0) return false;
    this.recalculateFollowPoints();
    for(let slot = 1; slot <= 2; slot++){
      const member = this.members[slot];
      if(!this.followerIn(slot)) continue;
      switch(member.state){
        case PartyFollowState.Reset:
        case PartyFollowState.FindPath:
        case PartyFollowState.WaitingForPath:
        case PartyFollowState.OffsetWaitDest:
        case PartyFollowState.PathWaitDest:
          continue;
      }
      member.cursor.copy(member.goal);
      member.cursorIndex = member.goalIndex;
      member.state = PartyFollowState.MovingToOffset;
    }
    if(!this.guestFollower) GameState.PartyManager?.invertFormation?.();
    return true;
  }

  /**
   * The point `distance` back along the trail, and the trail point after it.
   * With `stopAtIndex` it goes no further back than that point.
   * @returns false when the trail is too short.
   */
  getPointBackFromStart(
    distance: number,
    out: Vector3,
    outIndex: { value: number },
    stopAtIndex?: number
  ): boolean {
    outIndex.value = 0;
    if(this.count < 3){
      out.set(0, 0, 0);
      return false;
    }
    let i = prevIndex(this.writeHead);
    let remaining = distance;
    for(let left = this.count; left > 0; left--){
      const p = this.points[i];
      outIndex.value = i;
      if(remaining <= 0 || i === stopAtIndex){
        out.set(p.x, p.y, p.z);
        return true;
      }
      if(left === 1) break;
      const older = this.points[prevIndex(i)];
      const length = Math.sqrt(distSq(older, p));
      if(remaining <= length){
        const t = remaining / length;
        out.set(p.x + (older.x - p.x) * t, p.y + (older.y - p.y) * t, p.z + (older.z - p.z) * t);
        return true;
      }
      remaining -= length;
      i = prevIndex(i);
    }
    out.set(0, 0, 0);
    return false;
  }

  /** Take each follower's goal from the trail, never behind where it already is. */
  recalculateFollowPoints(): void {
    const index = { value: 0 };
    for(let slot = 1; slot <= 2; slot++){
      const member = this.members[slot];
      if(this.getPointBackFromStart(this.getSlotFollowDistance(slot), this._a, index, member.cursorIndex)){
        member.goal.copy(this._a);
        member.goalIndex = index.value;
      }
    }
  }

  /** A follower's goal on the trail, for other orders that need a place near the party. */
  getFollowGoal(partyIndex: number, out: Vector3): boolean {
    const member = this.member(partyIndex);
    if(!member || this.count < 3) return false;
    const index = { value: 0 };
    if(!this.getPointBackFromStart(this.getSlotFollowDistance(partyIndex), out, index)) out.copy(member.goal);
    return true;
  }

  /**
   * Walk along the trail from a member's place by `budget`, no further than
   * its goal or the newest point.
   * @returns what is left of the budget.
   */
  advancePointOnPath(budget: number, member: PartyFollowMember, out: Vector3, outIndex: { value: number }): number {
    out.copy(member.cursor);
    outIndex.value = member.cursorIndex;
    if(budget <= 0) return budget;
    if(distSq(member.goal, member.cursor) <= budget * budget){
      out.copy(member.goal);
      outIndex.value = member.goalIndex;
      return budget;
    }
    let remaining = budget;
    let i = member.cursorIndex;
    for(let steps = 0; steps < FOLLOW_RING_SIZE; steps++){
      const p = this.points[i];
      const length = Math.sqrt(distSq(p, out));
      if(length > remaining){
        const t = remaining / length;
        out.set(out.x + (p.x - out.x) * t, out.y + (p.y - out.y) * t, out.z + (p.z - out.z) * t);
        outIndex.value = i;
        return 0;
      }
      out.set(p.x, p.y, p.z);
      remaining -= length;
      outIndex.value = i;
      if(nextIndex(i) === this.writeHead) return remaining;
      i = nextIndex(i);
    }
    return remaining;
  }

  /** The side spot of a slot at a trail position with the given bearing. */
  applyFormationLateral(partyIndex: number, center: { x: number; y: number; z: number }, bearing: number, out: Vector3): void {
    const offsets = GameState.PartyManager?.getFormationOffsets?.();
    const slot = partyIndex === 2
      ? (offsets?.[2] ?? DEFAULT_FORMATION_SLOT2)
      : (offsets?.[1] ?? DEFAULT_FORMATION_SLOT1);
    const cos = Math.cos(bearing);
    const sin = Math.sin(bearing);
    const { x, y, z } = center;
    out.set(x + slot.x * cos - slot.y * sin, y + slot.x * sin + slot.y * cos, z);
  }

  /** A slot's side spot at its goal, for other orders that need a place near the party. */
  getApproachGoal(partyIndex: number, out: Vector3): boolean {
    const member = this.member(partyIndex);
    if(!member || this.count < 3) return false;
    const index = { value: 0 };
    if(!this.getPointBackFromStart(this.getSlotFollowDistance(partyIndex), out, index)){
      out.copy(member.goal);
      index.value = member.goalIndex;
    }
    this.applyFormationLateral(partyIndex, out, this.points[index.value].bearing, out);
    return true;
  }

  /**
   * Put a slot at its follow distance on the trail, whatever it did before.
   * @returns false while the trail is too short.
   */
  placeOnTrail(partyIndex: number): boolean {
    const member = this.member(partyIndex);
    const index = { value: 0 };
    if(!member || !this.getPointBackFromStart(this.getSlotFollowDistance(partyIndex), this._a, index)) return false;
    member.cursor.copy(this._a);
    member.goal.copy(this._a);
    member.cursorIndex = member.goalIndex = index.value;
    return true;
  }

  /**
   * Straighten the trail from the nearest follower to the leader: keep only
   * the points needed to get round corners, then space them out evenly. What
   * lies behind that follower stays as it is, so nobody loses their place.
   */
  smoothFollowPath(area?: Area, leader?: Creature): void {
    const start = this.members[this.closestSlot()].cursorIndex;
    const end = prevIndex(this.writeHead);
    if(this.count < 3 || start === end) return;

    const kept: Vector3[] = [toVector(this.points[start])];
    let i = nextIndex(start);
    let lastClear = i;
    while(i !== end){
      if(kept.length >= 2 * FOLLOW_RING_SIZE) break;
      const from = kept[kept.length - 1];
      if(this.lineToPoint(area, leader, from, i)){
        lastClear = i;
        i = nextIndex(i);
        continue;
      }
      if(distSq(from, this.points[lastClear]) > 1e-10){
        kept.push(toVector(this.points[lastClear]));
      }else{
        kept.push(toVector(this.points[i]));
        i = nextIndex(i);
        lastClear = i;
      }
    }
    if(!this.lineToPoint(area, leader, kept[kept.length - 1], end)){
      kept.push(toVector(this.points[lastClear]));
    }
    kept.push(toVector(this.points[end]));

    const before = (end - start + FOLLOW_RING_SIZE) % FOLLOW_RING_SIZE;
    let written = 0;
    let at = kept[0];
    this.writeHead = start;
    for(let n = 0; n < kept.length && written < FOLLOW_RING_SIZE; written++){
      const target = kept[n];
      const point = this.points[this.writeHead];
      const length = Math.sqrt(distSq(target, at));
      let next = target;
      if(length > SMOOTH_SPACING){
        const t = SMOOTH_SPACING / length;
        next = new Vector3(at.x + (target.x - at.x) * t, at.y + (target.y - at.y) * t, at.z + (target.z - at.z) * t);
      }else{
        n++;
      }
      if(next.x !== at.x || next.y !== at.y){
        point.bearing = Math.atan2(at.x - next.x, next.y - at.y);
      }
      point.x = next.x; point.y = next.y; point.z = next.z;
      this.writeHead = nextIndex(this.writeHead);
      at = next;
    }
    this.count = Math.max(0, Math.min(FOLLOW_RING_SIZE, this.count + (written - 1) - before));
    this.recalculateFollowPoints();
  }

  private lineToPoint(area: Area | undefined, leader: Creature | undefined, from: Vector3, index: number): boolean {
    if(!area || !leader) return true;
    this._b.copy(toVector(this.points[index]));
    return followLineClear(area, leader, from, this._b, { partyPasses: true });
  }
}

function toVector(p: { x: number; y: number; z: number }): Vector3 {
  return new Vector3(p.x, p.y, p.z);
}

function hasFollowOrder(creature: Creature): boolean {
  const queue = creature.actionQueue;
  for(let i = 0; i < (queue?.length ?? 0); i++){
    if(queue[i]?.type === ActionType.ActionFollowLeader) return true;
  }
  return false;
}

/** Shared by the party manager and the follow order. */
export const partyFollowPath = new PartyFollowPath();
