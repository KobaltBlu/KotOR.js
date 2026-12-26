import { Vector3 } from "@math";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { CombatFeatType } from "@core/enums/combat/CombatFeatType";
import { GameObjectConstant } from "@core/enums/module/GameObjectConstant";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import { findWalkableAttachmentAt } from "@engine/movement/areaMovementQueries";
import { ensureMovementState, setMovementAuthority } from "@engine/movement/creatureMovementState";
import { commitMovement } from "@engine/movement/movementCommitter";
import { MovementAuthority, MovementSource, MovementStatus } from "@engine/movement/types";
import { TURN_SPEED_FAST } from "@engine/movement/turnSpeeds";
import { findOpenWalkLocation } from "@engine/pathfinding/openWalkLocation";
import {
  FOLLOW_CATCH_UP,
  FOLLOW_HOLD_DIST_SQ,
  FOLLOW_JOIN_RATE,
  FOLLOW_RING_WARM_COUNT,
  FOLLOW_SPREAD_CLEAR,
  FOLLOW_SPREAD_DELAY,
  FOLLOW_STUCK_ITERATIONS,
  FOLLOW_WALK_SHARE,
  PartyFollowState,
  type PartyFollowMember,
} from "@engine/pathfinding/partyFollow";
import { FollowLine, followLineClear, testFollowLine } from "@engine/pathfinding/partyFollowLine";
import { partyFollowPath, FOLLOW_RING_SIZE } from "@engine/pathfinding/PartyFollowPath";
import { isSafeWalkPoint } from "@engine/pathfinding/safeWalkPoint";
import { GameState } from "@engine/runtime/GameState";
import type { Creature } from "@engine/module/creature/Creature";

/**
 * How a companion follows the leader, one frame at a time.
 *
 * The follower keeps a place on the leader's trail and a spot it is walking
 * to, on the trail or to its side of it. Both are moved on by the state
 * machine; the creature itself closes in on the spot.
 *
 * @file partyFollowStateMachine.ts
 */

/** Line tests along the trail use a slightly slimmer walker. */
const TRAIL_SLACK = 0.1;
/** Below this squared distance the follower is at its spot. */
const AT_SPOT_SQ = 0.001;
/** Further than this squared from where the last step left it, a follower was moved by something else. */
const MOVED_AWAY_SQ = 1;
/** Slower than this (world units a second) counts as standing. */
const STANDING_SPEED = 0.01;
/** Slowest run and walk of a follower (world units a second). */
const MIN_RATE = 1;
/** How far a safe spot may be from the goal when the side spot is taken. */
const FIND_PATH_RADIUS = 3;
/** Seconds before a walk back to the trail is given up. */
const FIND_PATH_TIMEOUT = 30;
/** How close that walk has to get. */
export const FIND_PATH_ARRIVE = 0.5;
/** A door that stays in the way is reported again this often (seconds). */
const BLOCKED_REPEAT = 1;

type Step = {
  owner: Creature;
  leader: Creature;
  slot: number;
  member: PartyFollowMember;
  /** What is left of this frame's distance. */
  budget: number;
  delta: number;
};

const _next = new Vector3();
const _side = new Vector3();
const _spot = new Vector3();
const _lane = new Vector3();
const _move = new Vector3();
const _index = { value: 0 };

const lengthSq = (a: Vector3, b: Vector3): number => a.distanceToSquared(b);

/**
 * A follower's walk or run rate. A stealthed one walks unless it has the
 * feat that lets it run.
 */
export function getEffectiveFollowRate(owner: Creature, run: boolean): number {
  const mayRun = !owner.stealthMode || !!owner.getHasFeat?.(CombatFeatType.STEALTH_RUN);
  const base = run && mayRun ? (owner.getRunSpeed?.() ?? 5.4) : (owner.getWalkSpeed?.() ?? 1.7);
  const factor = owner.movementSpeed > 0 ? owner.movementSpeed : 1;
  return Math.max(MIN_RATE, base * factor);
}

/**
 * How fast a follower goes: the leader's own speed while it keeps up, at
 * least a run when it is far off, and slowing down once the leader stands.
 * `cap` is the speed before the distance bands, the most it can report.
 */
export function followSpeed(owner: Creature, member: PartyFollowMember, leaderSpeed: number): { speed: number; cap: number } {
  const toGoal = lengthSq(member.goal, member.cursor);
  let cap: number;
  if(toGoal >= 16 || lengthSq(member.goal, member.sample) >= 100){
    const run = getEffectiveFollowRate(owner, true);
    cap = leaderSpeed > 0.1 ? Math.max(run, leaderSpeed) : run;
  }else if(leaderSpeed > 0.1){
    cap = leaderSpeed;
  }else if(toGoal < AT_SPOT_SQ){
    cap = getEffectiveFollowRate(owner, true) * FOLLOW_WALK_SHARE;
  }else{
    cap = Math.max(member.speed, getEffectiveFollowRate(owner, false) * 0.9);
  }
  const band = toGoal < 1 ? 0.9 : toGoal < 225 ? 1.2 : 1.5;
  return { speed: cap * band, cap };
}

/** One frame of following. */
export function stepPartyFollow(owner: Creature, leader: Creature, slot: number, delta: number): void {
  const member = partyFollowPath.member(slot);
  if(!member || !(delta > 0)) return;
  if(member.resample){
    member.sample.copy(owner.position);
    member.resample = false;
  }else if(lengthSq(member.leftAt, owner.position) > MOVED_AWAY_SQ){
    // Something else moved it in the meantime: its old spot means nothing now.
    member.state = PartyFollowState.Reset;
  }
  member.blockedTimer = Math.max(0, member.blockedTimer - delta);

  const { speed, cap } = followSpeed(owner, member, partyFollowPath.leaderSpeed);
  const step: Step = { owner, leader, slot, member, budget: speed * delta, delta };
  let again = true;
  while(again && step.budget >= 0){
    member.stuckCounter++;
    again = runState(step);
    if(member.stuckCounter > FOLLOW_STUCK_ITERATIONS){
      member.state = PartyFollowState.Reset;
      member.stuckCounter = 0;
    }
  }
  closeIn(owner, leader, member, cap, delta);
  member.leftAt.copy(owner.position);
}

/** @returns true to go on this frame. */
function runState(step: Step): boolean {
  const { member, owner } = step;
  switch(member.state){
    case PartyFollowState.Reset:
      member.sample.copy(owner.position);
      member.state = PartyFollowState.WaitingForPath;
      return true;
    case PartyFollowState.FindPath: return findPath(step);
    case PartyFollowState.Offset: return walkBesideTrail(step);
    case PartyFollowState.MovingToPath: return moveToTrail(step);
    case PartyFollowState.FollowingPath: return walkTrail(step);
    case PartyFollowState.MovingToOffset: return moveToSide(step);
    case PartyFollowState.WaitingForPath: return waitForTrail(step);
    case PartyFollowState.OffsetWaitDest: return waitForLeader(step, PartyFollowState.Offset);
    case PartyFollowState.PathWaitDest: return waitForLeader(step, PartyFollowState.FollowingPath);
    case PartyFollowState.Teleport: return skipForward(step);
  }
  return false;
}

/** Nothing to follow yet, or everything starts over: find the way in. */
function waitForTrail({ member, owner, leader, slot }: Step): boolean {
  if(partyFollowPath.count <= FOLLOW_RING_WARM_COUNT) return false;
  if(!partyFollowPath.placeOnTrail(slot)) return false;
  if(member.hold && lengthSq(leader.position, owner.position) < FOLLOW_HOLD_DIST_SQ) return false;
  member.hold = false;
  sideSpot(slot, member.cursor, member.cursorIndex, _side);
  if(followLineClear(owner.area, owner, member.sample, _side, { slack: TRAIL_SLACK })){
    member.state = PartyFollowState.MovingToOffset;
    return false;
  }
  if(followLineClear(owner.area, owner, member.sample, member.cursor, { slack: TRAIL_SLACK })){
    member.state = PartyFollowState.MovingToPath;
    return false;
  }
  member.state = PartyFollowState.FindPath;
  return true;
}

/** No straight line to the trail: walk there like anyone else would, then go on following. */
function findPath({ member, owner, slot }: Step): boolean {
  const area = owner.area;
  partyFollowPath.recalculateFollowPoints();
  member.cursor.copy(member.goal);
  member.cursorIndex = member.goalIndex;
  sideSpot(slot, member.goal, member.goalIndex, _side);
  floorHeight(owner, _side);
  if(isSafeWalkPoint(area, _side, owner)){
    _spot.copy(_side);
    member.state = PartyFollowState.OffsetWaitDest;
  }else{
    if(!area || !findOpenWalkLocation(area, member.goal, _spot, { radius: FIND_PATH_RADIUS, owner })) _spot.copy(member.goal);
    member.state = PartyFollowState.PathWaitDest;
  }
  queueWalkBack(owner, _spot);
  member.resample = true;
  return false;
}

/** The walk back to the trail and the check that it got there, ahead of the follow order. */
function queueWalkBack(owner: Creature, spot: Vector3): void {
  const factory = GameState.ActionFactory;
  const groupId = owner.actionQueue?.[0]?.groupId;
  const areaId = owner.area?.id ?? GameObjectConstant.OBJECT_INVALID;
  const check = new factory.ActionCheckMoveToFollowRadius(undefined, groupId);
  const move = new factory.ActionMoveToPoint(undefined, groupId);
  for(const action of [check, move]){
    action.setParameter(0, ActionParameterType.FLOAT, spot.x);
    action.setParameter(1, ActionParameterType.FLOAT, spot.y);
    action.setParameter(2, ActionParameterType.FLOAT, spot.z);
    action.setParameter(3, ActionParameterType.DWORD, areaId);
    action.setParameter(4, ActionParameterType.DWORD, GameObjectConstant.OBJECT_INVALID);
    action.setParameter(5, ActionParameterType.INT, 1);
  }
  check.setParameter(6, ActionParameterType.FLOAT, FIND_PATH_ARRIVE);
  move.setParameter(6, ActionParameterType.FLOAT, 0);
  move.setParameter(7, ActionParameterType.INT, 0);
  move.setParameter(8, ActionParameterType.FLOAT, FIND_PATH_TIMEOUT);
  owner.actionQueue.addFront(check);
  owner.actionQueue.addFront(move);
}

/** Hold until the goal on the trail is ahead again. */
function waitForLeader({ member }: Step, then: PartyFollowState): boolean {
  member.stuckCounter = 0;
  let i = member.cursorIndex;
  while(i !== member.goalIndex){
    if(i === partyFollowPath.writeHead) return false;
    i = (i + 1) % FOLLOW_RING_SIZE;
  }
  if(i === partyFollowPath.writeHead) return false;
  if(member.goalIndex === member.cursorIndex){
    const point = partyFollowPath.points[i];
    if(distanceSqTo(point, member.cursor) <= distanceSqTo(point, member.goal)) return false;
  }
  member.state = then;
  return true;
}

/** Straight to the place on the trail. */
function moveToTrail(step: Step): boolean {
  const { member, owner } = step;
  const arrived = stepTowards(step, member.cursor, _next);
  const { line, objectId } = testFollowLine(owner.area, owner, member.sample, _next, { slack: TRAIL_SLACK });
  if(line === FollowLine.Clear){
    member.sample.copy(_next);
    member.trailTime = 0;
    if(arrived) member.state = PartyFollowState.FollowingPath;
    return arrived;
  }
  if(line === FollowLine.Creature) member.state = PartyFollowState.Teleport;
  else if(line === FollowLine.Solid) reportBlocked(owner, member, objectId);
  return false;
}

/** In the leader's tracks, until there has been room to the side for a while. */
function walkTrail(step: Step): boolean {
  const { member, owner, slot } = step;
  const area = owner.area;
  const left = partyFollowPath.advancePointOnPath(step.budget, member, _next, _index);
  let index = _index.value;
  member.trailTime += step.delta;
  let test = testFollowLine(area, owner, member.cursor, _next, { slack: TRAIL_SLACK });
  if(test.line === FollowLine.Creature){
    // Cutting the corner may be what hits them: try the next trail point itself.
    if(member.cursorIndex !== index){
      const reached = index;
      index = member.cursorIndex;
      if(distanceSqTo(partyFollowPath.points[index], owner.position) < 1e-10 && index + 1 <= reached){
        index = (index + 1) % FOLLOW_RING_SIZE;
      }
      const point = partyFollowPath.points[index];
      _next.set(point.x, point.y, point.z);
    }
    test = testFollowLine(area, owner, member.cursor, _next, { slack: TRAIL_SLACK });
    if(test.line === FollowLine.Creature){
      member.state = PartyFollowState.Teleport;
      return false;
    }
  }
  if(test.line === FollowLine.Party) return false;
  if(test.line === FollowLine.Solid){
    step.budget = 0;
    reportBlocked(owner, member, test.objectId);
    return false;
  }
  member.cursor.copy(_next);
  member.sample.copy(_next);
  member.cursorIndex = index;
  member.stuckCounter = 0;
  step.budget = left;
  if(member.trailTime >= FOLLOW_SPREAD_DELAY && hasRoomToSpread(owner, member, slot)){
    member.state = PartyFollowState.MovingToOffset;
    step.budget = 0;
  }
  return false;
}

/** Is the side spot free, and the lane it would walk for the next few metres? */
function hasRoomToSpread(owner: Creature, member: PartyFollowMember, slot: number): boolean {
  const area = owner.area;
  sideSpot(slot, member.cursor, member.cursorIndex, _lane);
  if(!followLineClear(area, owner, member.cursor, _lane)) return false;
  let covered = 0;
  let i = member.cursorIndex;
  for(let n = 0; n < FOLLOW_RING_SIZE && covered < FOLLOW_SPREAD_CLEAR; n++){
    const last = i === member.goalIndex;
    if(last){
      sideSpot(slot, member.goal, i, _side);
      const length = _side.distanceTo(_lane);
      if(length < 1e-6) return false;
      _side.sub(_lane).multiplyScalar((FOLLOW_SPREAD_CLEAR - covered) / length).add(_lane);
    }else{
      sideSpot(slot, partyFollowPath.points[i], i, _side);
      if(lengthSq(_side, _lane) < 1e-10) return false;
    }
    if(!followLineClear(area, owner, _lane, _side)) return false;
    if(last) return true;
    covered += _side.distanceTo(_lane);
    _lane.copy(_side);
    i = (i + 1) % FOLLOW_RING_SIZE;
  }
  return true;
}

/** From the trail out to the side spot. */
function moveToSide(step: Step): boolean {
  const { member, owner, slot } = step;
  const area = owner.area;
  sideSpot(slot, member.cursor, member.cursorIndex, _side);
  const arrived = stepTowards(step, _side, _next);
  if(followLineClear(area, owner, member.sample, _next, { slack: TRAIL_SLACK })){
    member.sample.copy(_next);
    if(arrived) member.state = PartyFollowState.Offset;
    return arrived;
  }
  const { line } = testFollowLine(area, owner, member.sample, member.cursor, { slack: TRAIL_SLACK });
  if(line === FollowLine.Party) return false;
  if(line === FollowLine.Clear){
    member.state = PartyFollowState.MovingToPath;
    return true;
  }
  member.state = PartyFollowState.Teleport;
  return false;
}

/** Beside the trail, in formation; back onto it when something is in the lane. */
function walkBesideTrail(step: Step): boolean {
  const { member, owner, slot } = step;
  const area = owner.area;
  const points = partyFollowPath.points;
  partyFollowPath.advancePointOnPath(step.budget, member, _next, _index);
  const index = _index.value;
  const before = (index + FOLLOW_RING_SIZE - 1) % FOLLOW_RING_SIZE;
  const segment = Math.sqrt(distanceSqTo(points[before], points[index]));
  const share = segment > 1e-6 ? Math.sqrt(distanceSqTo(points[before], _next)) / segment : 1;
  sideSpot(slot, points[before], before, _side);
  sideSpot(slot, points[index], index, _spot);
  _spot.sub(_side).multiplyScalar(share).add(_side);
  floorHeight(owner, _spot);
  if(followLineClear(area, owner, member.sample, _spot)
    && followLineClear(area, owner, _spot, _next, { partyPasses: true })){
    member.sample.copy(_spot);
    member.cursor.copy(_next);
    member.cursorIndex = index;
    member.stuckCounter = 0;
    return false;
  }
  member.state = PartyFollowState.MovingToPath;
  return true;
}

/** Someone stands on the trail: take the next free point past them. */
function skipForward(step: Step): boolean {
  const { member, owner } = step;
  member.stuckCounter = 0;
  let i = member.cursorIndex;
  for(let n = 0; n < FOLLOW_RING_SIZE; n++){
    i = (i + 1) % FOLLOW_RING_SIZE;
    if(i === partyFollowPath.writeHead) return false;
    const point = partyFollowPath.points[i];
    _next.set(point.x, point.y, point.z);
    if(!isSafeWalkPoint(owner.area, _next, owner)) continue;
    member.cursor.copy(_next);
    member.cursorIndex = i;
    member.sample.copy(_next);
    member.state = PartyFollowState.MovingToPath;
    step.budget = 0;
    return false;
  }
  return false;
}

/**
 * A step from the follower's spot towards a point, at the pace for joining.
 * Takes what it uses from the budget.
 */
function stepTowards(step: Step, target: Vector3, out: Vector3): boolean {
  const reach = step.budget * FOLLOW_JOIN_RATE;
  const distance = target.distanceTo(step.member.sample);
  if(distance <= reach){
    out.copy(target);
    step.budget -= distance / FOLLOW_JOIN_RATE;
    return true;
  }
  out.copy(target).sub(step.member.sample).multiplyScalar(reach / distance).add(step.member.sample);
  step.budget = 0;
  return false;
}

/** A slot's side spot at a place on the trail. */
function sideSpot(slot: number, center: { x: number; y: number; z: number }, index: number, out: Vector3): void {
  partyFollowPath.applyFormationLateral(slot, center, partyFollowPath.points[index].bearing, out);
}

function distanceSqTo(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number {
  const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
  return dx * dx + dy * dy + dz * dz;
}

function floorHeight(owner: Creature, point: Vector3): void {
  const floor = owner.area ? findWalkableAttachmentAt(owner.area, point, owner.room) : undefined;
  if(floor) point.z = floor.z;
}

/** Tell the follower's scripts that a door or object is in its way, so it can open it. */
function reportBlocked(owner: Creature, member: PartyFollowMember, objectId: number | undefined): void {
  if(objectId === member.blockedBy && member.blockedTimer > 0) return;
  member.blockedBy = objectId;
  member.blockedTimer = BLOCKED_REPEAT;
  const object = objectId == null ? undefined : GameState.GameObjectManager?.GetObjectById?.(objectId);
  if(!object) return;
  ensureMovementState(owner).blockingObject = object;
  owner.onBlocked?.();
}

/** Bring the creature to its spot, and its look and gait along. */
function closeIn(owner: Creature, leader: Creature, member: PartyFollowMember, cap: number, delta: number): void {
  const fromX = owner.position.x, fromY = owner.position.y;
  const apart = lengthSq(member.sample, owner.position);
  const clear = followLineClear(owner.area, owner, member.sample, owner.position);
  if(apart < AT_SPOT_SQ){
    if(clear) placeFollower(owner, member.sample, delta);
  }else if(clear){
    _move.copy(owner.position);
    _move.x += (member.sample.x - owner.position.x) * FOLLOW_CATCH_UP;
    _move.y += (member.sample.y - owner.position.y) * FOLLOW_CATCH_UP;
    placeFollower(owner, _move, delta);
  }else if(isSafeWalkPoint(owner.area, member.sample, owner)){
    placeFollower(owner, member.sample, delta);
  }else{
    member.stuckCounter++;
  }

  const dx = owner.position.x - fromX;
  const dy = owner.position.y - fromY;
  if(dx === 0 && dy === 0){
    lookAtLeader(owner, leader, member);
  }else{
    owner.lookAt?.(undefined);
    const length = Math.hypot(dx, dy);
    member.heading.set(dx / length, dy / length, 0);
    owner.setFacing(Math.atan2(-dx, dy), false, TURN_SPEED_FAST);
    member.stuckCounter = 0;
  }

  let speed = Math.hypot(dx, dy) / delta;
  if(speed > 1e-7) speed = (member.speed + speed) * 0.5;
  if(speed < STANDING_SPEED) speed = 0;
  member.speed = Math.min(speed, cap);
  setGait(owner, member.speed);
}

function placeFollower(owner: Creature, target: Vector3, delta: number): void {
  const origin = owner.position.clone();
  if(target.x === origin.x && target.y === origin.y) return;
  setMovementAuthority(owner, MovementAuthority.FollowLeader);
  const finalPosition = target.clone();
  const floor = owner.area ? findWalkableAttachmentAt(owner.area, finalPosition, owner.room) : undefined;
  if(floor) finalPosition.z = floor.z;
  commitMovement(
    owner,
    {
      source: MovementSource.FollowLeader,
      status: MovementStatus.Moving,
      origin,
      finalPosition,
      acceptedDisplacement: finalPosition.clone().sub(origin),
      actualDistance: Math.hypot(finalPosition.x - origin.x, finalPosition.y - origin.y),
      room: floor?.room,
      groundFace: floor?.face,
    },
    { delta }
  );
}

/** The animation goes by the follower's own speed. */
function setGait(owner: Creature, speed: number): void {
  owner.force = 0;
  owner.speed = speed;
  owner.moveDirOverride = undefined;
  if(!(speed > 0)){
    owner.walk = false;
    owner.clearLocomotionAnimation?.();
    return;
  }
  owner.walk = speed < getEffectiveFollowRate(owner, true) * FOLLOW_WALK_SHARE;
  owner.setAnimationState(owner.walk ? ModuleCreatureAnimState.WALKING : ModuleCreatureAnimState.RUNNING);
}

/**
 * A standing follower watches the leader with its head. Its body only turns
 * when the leader is off to a side the head can't reach.
 */
function lookAtLeader(owner: Creature, leader: Creature, member: PartyFollowMember): void {
  owner.lookAt?.(leader);
  const dx = leader.position.x - owner.position.x;
  const dy = leader.position.y - owner.position.y;
  const length = Math.hypot(dx, dy);
  if(length < 1e-6) return;
  const facing = owner.facingAnim ? owner.facing : owner.rotation.z;
  const ahead = (dx * -Math.sin(facing) + dy * Math.cos(facing)) / length;
  const reach = Math.cos(owner.headMaxHorizontalAngle ?? Math.PI / 6);
  if(Math.abs(ahead) >= reach) return;
  member.heading.set(dx / length, dy / length, 0);
  owner.setFacing(Math.atan2(-dx, dy), false, TURN_SPEED_FAST);
}
