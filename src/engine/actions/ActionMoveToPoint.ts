import { Vector3 } from "@math";
import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionType } from "@core/enums/actions/ActionType";
import { Action } from "@engine/actions/Action";
import { Utility } from "@core/utility/Utility";
import { GameState } from "@engine/runtime/GameState";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { TURN_SPEED_FAST } from "@engine/movement/turnSpeeds";
import { getPathPersonalSpace } from "@engine/combat/attackRange";
import { getUseRange, isInUseRange } from "@engine/actions/useRange";
import { snapLiveChaseDest } from "@engine/actions/liveChaseDestination";
import { beginInterAreaPath } from "@engine/pathfinding/interAreaPath";
import { WALK_BACK_DOT } from "@engine/pathfinding/locomotion";
import {
  CreatureWalkResult,
  tickCreatureWalk,
} from "@engine/pathfinding/creatureWalk";
import {
  buildWalkPath,
  WalkPathCode,
  type PathFindInfoLite,
} from "@engine/pathfinding/walkPath";
import {
  dropWalkmeshBlockedPathPrefix,
  findWalkClearDetour,
  isWalkmeshEdgeWalkClear,
  isWalkmeshHopBlocked,
  isWalkmeshLegClear,
  pathHopsAreWalkClear,
} from "@engine/pathfinding/pathHopsClear";
import { ComputedPath } from "@engine/pathfinding/ComputedPath";
import { findOpeningDoorOnLine, isDoorAboutToOpen } from "@engine/pathfinding/doorOpening";
import type { Door } from "@engine/module/door/Door";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { reachTransition } from "@engine/actions/reachTransition";
import { findOpenWalkLocation } from "@engine/pathfinding/openWalkLocation";
import { isSafeWalkPoint } from "@engine/pathfinding/safeWalkPoint";
import { hasVisualLos } from "@engine/pathfinding/visualLos";
import { isStrandedWalkGoal, isWalkIslandFace, nearestPointOnWalkerPart } from "@engine/pathfinding/walkIslands";
import { hasClearWalkLine } from "@engine/pathfinding/walkLineClear";
import { isCreatureCapsuleClear } from "@engine/pathfinding/creatureCapsuleClear";
import { ensureSafeStandingPosition, moveToSafeSpotNear } from "@engine/pathfinding/safeStanding";
import {
  CreatureLocoState,
  setCreatureLocoState,
} from "@engine/pathfinding/creatureLoco";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import type { Creature } from "@engine/module/creature/Creature";

import { isCreature } from "@engine/module/guards/isCreature";
import { isGameObject } from "@engine/module/guards/isGameObject";
import { isWaypoint } from "@engine/module/guards/isWaypoint";
import { canMoveByAIState } from "@engine/module/creature/aiState";
import { teleportObject } from "@engine/movement/teleport";

const _safeDest = new Vector3();
const _rangeEdge = new Vector3();

/** Min seconds between jam repath+detour attempts on one ActionMoveToPoint. */
const JAM_REPATH_COOLDOWN_S = 0.5;
/** Blocked in place this long (seconds) with a clear next hop counts as a stall. */
const DRIVE_STALL_S = 0.5;
/** Less than this (metres) over a blocked step is no progress. */
const DRIVE_STALL_MOVED = 1e-3;
/** Detours a stalled move may take before it gives up. */
const DRIVE_STALL_MAX_ESCAPES = 3;
/** A step that covers less than this share of its expected headway is stalled. */
const STEP_STALL_PROGRESS = 0.25;
/** Distance at which an intermediate waypoint the walker can't step onto counts as reached. */
const WAYPOINT_ARRIVE = 0.5;
/** Distance at which a waypoint is reached even if the next leg looks blocked. */
const WAYPOINT_ARRIVE_EXACT = 0.1;
/** The walker is on the waypoint. */
const ON_WAYPOINT = 1e-3;
/** Walking into somebody this many times ends the order, in both games. */
const MAX_WALK_BUMPS = 6;
/** How far a walker standing too close to something is moved before it plans a way round. */
const SAFE_START_RADIUS = 2.0;
/** A fighter with less than this to go looks for a way right round the fight, from where it stands. */
const CLOSE_QUARTERS = 5.0;
/**
 * While a body-block keeps dropping the path, replot at most this often. The
 * walk tick clears the path on every blocked step, so without a cadence a
 * jammed creature replots on every update tick, which the uncapped loop runs
 * several times per frame. Roughly one retry per 30 Hz frame.
 */
export const BLOCKED_REPLOT_INTERVAL_S = 1 / 30;
/** A failed plan waits this long, plus up to the jitter, before moving on. */
const PLAN_FAILED_WAIT_S = 2.0;
const PLAN_FAILED_WAIT_JITTER_S = 2.0;

/**
 * PreferWalkable / tiny 0.05 snaps can leave a dest on a walk face whose
 * capsule overlaps NonWalk. Ring-search a capsule-safe dest nearby.
 *
 * A dest on a walkmesh island the walker is not on (the walkable top of a
 * morgue slab a corpse lies on) cannot be planned to: look for one off it,
 * or failing that the closest point the walker can reach.
 *
 * A spot within `reach` of the dest comes first: a door is no use from further.
 */
function snapCapsuleSafeDest(
  owner: Creature,
  dest: Vector3,
  reach = Infinity
): void {
  const area = owner.area;
  if(!area) return;
  const walkerFace = typeof area.findWalkFaceAt === 'function' ? area.findWalkFaceAt(owner.position) : undefined;
  const stranded = typeof area.findWalkFaceAt === 'function'
    && isStrandedWalkGoal(area.findWalkFaceAt(dest), walkerFace);
  if(!stranded && isSafeWalkPoint(area, dest, owner)) return;
  const perspace = getPathPersonalSpace(owner) || 0.5;
  const onFloor = stranded ? (p: Vector3) => !isWalkIslandFace(area.findWalkFaceAt(p)) : undefined;
  const search = (accept?: (p: Vector3) => boolean) => findOpenWalkLocation(area, dest, _safeDest, {
    radius: Math.max(2, perspace * 2),
    personalSpace: perspace,
    owner,
    accept,
  });
  const inReach = (p: Vector3) => Utility.Distance2D(p, dest) <= reach && (!onFloor || onFloor(p));
  const findOpen = () => (Number.isFinite(reach) && search(inReach)) || search(onFloor);
  if(findOpen()){
    dest.copy(_safeDest);
    return;
  }
  // Nothing open beside a stranded goal (Greeta stands in the middle of the
  // pit behind the Czerka counter): end the walk as close to it as the walker
  // can get, the way the game's path search settles for its closest result.
  if(stranded && nearestPointOnWalkerPart(walkerFace, dest, _safeDest)){
    dest.copy(_safeDest);
    if(findOpen()) dest.copy(_safeDest);
  }
}

/**
 * Where a creature's last move resolved its raw goal (walkable + capsule-safe).
 * A radius check re-sends the same goal every few ticks while short of it;
 * resolving it again each time re-runs the open-spot ring search for nothing.
 */
type ResolvedGoal = { raw: Vector3; dest: Vector3; areaId: number; time: number };
const resolvedGoals = new WeakMap<Creature, ResolvedGoal>();
const RESOLVED_GOAL_TTL_S = 1.0;

/**
 * Height of the line from the mover to its goal. Just off the ground, so that
 * rounding on the floor itself never counts as a wall.
 */
const GOAL_LINE_HEIGHT = 0.05;

/** Seconds a mover may stand still behind a wall; planning a long way round takes a while. */
const WALL_STALL_S = 2;

/**
 * ActionMoveToPoint class.
 *
 * Move-to-point — path + creature walk update trapezoid stepping
 * (not a force-mover speed hack).
 *
 * @file ActionMoveToPoint.ts
 */
export class ActionMoveToPoint extends Action {

  target_position: Vector3 = new Vector3();
  real_target_position: Vector3 = new Vector3();
  /**
   * Where the live chase target stood when the current dest was planned. The
   * dest itself is an open spot near the target, which for a big creature can
   * sit further from it than the drift threshold, so drift is measured from
   * here instead.
   */
  liveChasePlannedFrom: Vector3 | undefined;

  /** Lite pathfind info — lastCode / endpoints for early-out. */
  pathFindInfo: PathFindInfoLite | undefined;

  /**
   * Seconds remaining before the next jam repath+detour is allowed.
   * Throttles escapeWalkmeshJam so blocked creatures do not replot every tick.
   */
  jamRepathCooldown = 0;
  /** A wall stood between the mover and the goal at some point of this move. */
  private cameRoundWall = false;
  /** Where, and for how many seconds, the mover has stood behind that wall. */
  private wallStallFrom: Vector3 = new Vector3(Infinity, Infinity, Infinity);
  private wallStallTime = 0;

  private bumpsCounted = false;

  /** Something kept the last step from getting nearer the waypoint. */
  private waypointHindered = false;

  /** The target ends the move once in its use range (not a waypoint). */
  private useRangeTarget = false;

  /** A clear straight line leads to where the waypoint comes within range. */
  private aimsAtRangeEdge = false;
  /** No such line: the walk goes right up to the waypoint. */
  private goesUpToWaypoint = false;
  /** One of the two is settled when the walk sets off. */
  private waypointStopChosen = false;

  /** Seconds before a body-blocked creature may replot again (see BLOCKED_REPLOT_INTERVAL_S). */
  blockedReplotCooldown = 0;

  /**
   * Seconds the walk has been blocked in place while the path still calls
   * the next hop clear (see {@link DRIVE_STALL_S}).
   */
  driveStallTime = 0;
  /** Detours taken to get out of such a stall (see {@link DRIVE_STALL_MAX_ESCAPES}). */
  driveStallEscapes = 0;

  /**
   * A door that blocked the last step while it was swinging open. The mover
   * stands in its pause pose until the door is open, the way the game's walk
   * update stops a creature whose step hits something that is not a creature,
   * instead of running in place against it or detouring away from it.
   */
  waitingForDoor: Door | undefined;

  constructor( actionId: number = -1, groupId: number = -1 ){
    super(actionId, groupId);
    this.type = ActionType.ActionMoveToPoint;

    //PARAMS
    // 0 - float: target x
    // 1 - float: target y
    // 2 - float: target z
    // 3 - dword: destination area object id
    // 4 - dword: target object id (or invalid)
    // 5 - int: packed flags (bit 0 = run, bit 1 = client path, bit 2 = timeout check, bit 3 = cutscene/direct walk, bit 9 = straight line, bit 10 = personal space)
    // 6 - float: arrival distance tolerance / range
    // 7 - int: client-side path id
    // 8 - float: timeout countdown in seconds (default 30.0; <=0 disables timeout / jump)
    // 9 - float: formation offset X
    // 10 - float: formation offset Y
    // 11 - dword: timeout expiration timestamp days
    // 12 - dword: timeout expiration timestamp ms
  }

  /**
   * The goal is within the move's range but something solid stands between:
   * the move then has to walk all the way instead of stopping short.
   */
  private isGoalBehindWall(owner: Creature): boolean {
    const range = this.getParameter<number>(6) || 0;
    if(owner.position.distanceToSquared(this.target_position) >= range * range) return false;
    return !this.hasClearLineToGoal(owner, owner.position);
  }

  /**
   * The path toward a goal behind a wall led no further: the mover has stood
   * in one spot for {@link WALL_STALL_S}. A door still opening on the way is
   * worth waiting for.
   */
  private isStuckBehindWall(owner: Creature, behindWall: boolean, delta: number): boolean {
    if(!behindWall || owner.position.distanceTo(this.wallStallFrom) > DRIVE_STALL_MOVED){
      this.wallStallFrom.copy(owner.position);
      this.wallStallTime = 0;
      return false;
    }
    this.wallStallTime += delta;
    if(this.wallStallTime < WALL_STALL_S) return false;
    if(findOpeningDoorOnLine(owner.area, owner.position, this.target_position)){
      this.wallStallTime = 0;
      return false;
    }
    return true;
  }

  private hasClearLineToGoal(owner: Creature, from: Vector3): boolean {
    return hasVisualLos(owner.area, from, this.target_position, { eyeHeight: GOAL_LINE_HEIGHT });
  }

  update(delta: number = 0): ActionStatus {
    if(!isCreature(this.owner))
      return ActionStatus.FAILED;

    if(!canMoveByAIState(this.owner)){
      this.owner.force = 0;
      this.owner.speed = 0;
      return ActionStatus.FAILED;
    }

    if(!this.bumpsCounted){
      this.bumpsCounted = true;
      this.owner.walkBumpCount = 0;
      this.owner.reportedInTheWay = undefined;
    }

    if(this.jamRepathCooldown > 0){
      this.jamRepathCooldown = Math.max(0, this.jamRepathCooldown - delta);
    }
    if(this.blockedReplotCooldown > 0){
      const left = this.blockedReplotCooldown - delta;
      // Snap float residue so the cadence expires on the tick it should.
      this.blockedReplotCooldown = left > 1e-6 ? left : 0;
    }


    const destAreaId = this.getRawNumberParameter(3);
    const ownerAreaId = this.owner.area?.id;
    if(
      typeof destAreaId === 'number' &&
      typeof ownerAreaId === 'number' &&
      destAreaId !== ownerAreaId
    ){
      if(!this.owner.interAreaWaypoints?.length){
        beginInterAreaPath(this.owner, undefined, destAreaId);
      }
      if(this.owner.interAreaWaypoints?.length){
        const check = new GameState.ActionFactory.ActionCheckInterAreaPathfinding(undefined, this.groupId);
        this.owner.actionQueue.addFront(check);
        return ActionStatus.COMPLETE;
      }
      return ActionStatus.FAILED;
    }

    this.target_position.set(
      this.getParameter<number>(0),
      this.getParameter<number>(1),
      this.getParameter<number>(2),
    );

    const behindWall = this.isGoalBehindWall(this.owner);
    if(behindWall) this.cameRoundWall = true;
    if(this.isStuckBehindWall(this.owner, behindWall, delta)){
      this.stopMoving(this.owner);
      this.setComputedPath(undefined);
      return ActionStatus.COMPLETE;
    }
    const askedRange = behindWall ? 0.1 : (this.getParameter<number>(6) || 0.1);
    const moveFlags = this.getParameter<number>(5) || 0;
    // Stealth or a speed limit turns an ordered run into a walk.
    const run = (moveFlags & 0x01) !== 0 && !this.owner.limitMovementSpeed;

    this.real_target_position.copy(this.target_position);

    // Client resolve so KeepCorpse shells (removed from GetObjectById) still work
    // as use-range destinations for ActionUseObject → queueMoveIntoUseRange.
    const param4 = this.parameters[4];
    if(param4?.type === ActionParameterType.DWORD && typeof GameState.GameObjectManager?.GetClientObjectById === 'function'){
      this.target = GameState.GameObjectManager.GetClientObjectById(param4.value as number);
    }else{
      this.target = this.getParameter<GameObject>(4);
    }
    const chaseLive = this.isChase();
    // Use-object / MoveToObject set param-4 to the use target.
    // Walk-update use-range early-out stops locomotion once in range —
    // Move must complete then too, or OpenDoor/UseObject sit
    // behind a never-finishing Move (arrive + re-click to interact).
    // A waypoint is a place, not something used: the move's own range decides
    // arrival (a walker asked for 0.45 m must not stop at use range ~0.5 m and
    // have its script ask again forever).
    const useRangeTarget = !!(
      this.target &&
      isGameObject(this.target) &&
      !isWaypoint(this.target)
    );
    this.useRangeTarget = useRangeTarget;

    if(useRangeTarget){
      if(chaseLive){
        this.real_target_position.copy(this.target.position);
      }

      // Use-object completion uses in-use-range (+ slack), not the
      // raw param-6 distance alone. Walk-update's use-range early-out can
      // freeze locomotion while dist is still slightly above param-6 — that left
      // end_m01aa k_pend_traskdl40 Pause→Move→Resume stuck forever, and the same
      // gap blocked door/placeable UseObject after walking into range.
      // Dead corpses / KeepCorpse shells are static use targets (not live chase).
      if(isInUseRange(this.owner, this.target) || Utility.Distance2D(this.owner.position, this.real_target_position) <= askedRange){
        this.stopMoving(this.owner, false);
        this.setComputedPath(undefined);
        reachTransition(this.owner, this.target);
        return ActionStatus.COMPLETE;
      }

      if(chaseLive){
        // Continuous live chase can last longer than the combat-state window (8s).
        // Refresh combat state while still closing on a living combat target so
        // clearing combat state does not wipe scheduled actions mid-approach.
        this.refreshCombatStateDuringChase(this.owner);
        const distanceToLive = Utility.Distance2D(this.owner.position, this.real_target_position);
        if(this.shouldRepathToMovingTarget(distanceToLive)){
          // In-place live chase — keep walkSpeedFactor (no COMPLETE / dispose)
          this.repathToLiveTargetInPlace();
        }
      }
    }

    // A goal under 0.1 m away is not walked to: the mover is placed on it
    // when that spot is safe to stand on, and the move ends either way. A
    // melee back-off of a few centimetres relies on this to actually reach
    // its range; stopping short left it backing off again every frame.
    if(!useRangeTarget && this.owner.position.distanceToSquared(this.target_position) < 0.01){
      if(isSafeWalkPoint(this.owner.area, this.target_position, this.owner)){
        teleportObject(this.owner, this.target_position, 0, 0, {
          caller: 'ActionMoveToPoint.nearGoal',
        });
      }
      this.stopMoving(this.owner);
      this.setComputedPath(undefined);
      return ActionStatus.COMPLETE;
    }

    if(this.waitingForDoor){
      if(isDoorAboutToOpen(this.waitingForDoor)){
        this.pauseWalkInPlace(this.owner);
        return this.tickMoveTimeout(this.owner, delta) ? ActionStatus.COMPLETE : ActionStatus.IN_PROGRESS;
      }
      this.waitingForDoor = undefined;
    }

    if(!this.computedPath?.points?.length){
      // Body-blocked (the walk tick dropped the path): wait for the retry
      // cadence. The walk tick already paused the creature; the move timeout
      // keeps counting so a jam still ends in the jump fallback.
      if((this.owner.pathBlockFailCount | 0) > 0 && this.blockedReplotCooldown > 0){
        return this.tickMoveTimeout(this.owner, delta) ? ActionStatus.COMPLETE : ActionStatus.IN_PROGRESS;
      }
      if((this.owner.pathBlockFailCount | 0) > 0){
        this.blockedReplotCooldown = BLOCKED_REPLOT_INTERVAL_S;
      }
      const area = this.owner.area;
      const toWaypoint = isWaypoint(this.target);
      if(toWaypoint && !behindWall && Utility.Distance2D(this.owner.position, this.target_position) <= askedRange){
        this.stopMoving(this.owner);
        this.setComputedPath(undefined);
        return ActionStatus.COMPLETE;
      }
      // Fresh plot only — Incomplete resume must not re-snap endpoints every
      // frame (jitters dest and forces traverseToPoint to restart).
      if(this.pathFindInfo?.lastCode === WalkPathCode.Incomplete){
        this.keepPlannedGoal();
      }else{
        if(toWaypoint) this.chooseWaypointStop(this.owner, askedRange, behindWall);
        else if(useRangeTarget && !isCreature(this.target)) this.aimForUseRange(this.owner, askedRange, behindWall);
        if(!this.aimsAtRangeEdge) this.resolveGoal(this.owner, chaseLive);
      }
      this.calculatePath();
      // How near the walker is counts from the waypoint itself.
      if(this.aimsAtRangeEdge) this.target_position.copy(this.real_target_position);
    }
    const range = this.goesUpToWaypoint
      ? Math.min(askedRange, Math.max(WAYPOINT_ARRIVE_EXACT, getPathPersonalSpace(this.owner)))
      : askedRange;

    // Incomplete mid-plot (budget / smooth resume): keep trying next tick.
    // Empty-but-truthy computedPath must not skip replot (walk-in-place bug).
    if(this.pathFindInfo?.lastCode === WalkPathCode.Incomplete && !this.computedPath?.points?.length){
      this.pauseWalkInPlace(this.owner);
      return ActionStatus.IN_PROGRESS;
    }

    // A door on the way that is already being opened (typically by the same
    // script that queued this move) is not a reason to give up: replot next
    // tick once it has opened.
    if(
      !this.computedPath?.points?.length &&
      findOpeningDoorOnLine(this.owner.area, this.owner.position, this.target_position)
    ){
      this.pauseWalkInPlace(this.owner);
      return ActionStatus.IN_PROGRESS;
    }

    if(!this.computedPath?.points?.length){
      // Poison / unreachable plot — try walk-clear ring detour before failing.
      if(this.tryWalkClearDetour(this.owner) && this.computedPath?.points?.length){
        // Fall through to walk the detour path this frame.
      }else{
        return this.failPlan(this.owner);
      }
    }

    // A path with points still ahead keeps walking until within 0.5 m, even
    // inside a larger range. That cap must never loosen a smaller range: a
    // 0.47 m melee back-off with range 0 used to count as arrived without a
    // single step, so the attacker backed off again every frame.
    const distance = Utility.Distance2D(this.owner.position, this.target_position);
    const arrive = this.computedPath.points.length > 1 ? Math.min(range, 0.5) : range;
    if(distance > arrive){
      let walkResult: CreatureWalkResult | undefined;
      let stepGoal: Vector3 | undefined;
      const orders = this.owner.actionQueue;
      const isQueued = orders?.[0] === this;
      const stepFromX = this.owner.position.x;
      const stepFromY = this.owner.position.y;

      const point = this.computedPath.points[0];
      if(point){
        const pointDistance = Utility.Distance2D(this.owner.position, point.vector);
        if(!this.isPathPointReached(this.owner, pointDistance, range)){
          stepGoal = point.vector;
          walkResult = this.stepWalkUpdate(this.owner, point.vector, run, delta);
        }else{
          this.computedPath.pop();
          this.waypointHindered = false;
          const next = this.computedPath.points[0];
          if(next){
            stepGoal = next.vector;
            walkResult = this.stepWalkUpdate(this.owner, next.vector, run, delta);
          }
        }
      }

      // A script that heard of the step dropped this move for something else.
      if(isQueued && !orders.includes(this)) return ActionStatus.COMPLETE;

      this.waypointHindered = walkResult === CreatureWalkResult.BLOCKED ||
        this.isStepStalled(this.owner, stepFromX, stepFromY, stepGoal, run, delta);
      if(walkResult === CreatureWalkResult.ARRIVED){
        this.consumeArrivedPathPoint(this.owner, range);
      }

      // The path can stop short of the goal. Behind a wall, its end is as
      // close as the mover gets, and the move is over.
      if(
        behindWall &&
        this.computedPath && !this.computedPath.points.length &&
        this.pathFindInfo?.lastCode === WalkPathCode.Ready
      ){
        this.stopMoving(this.owner);
        this.setComputedPath(undefined);
        return ActionStatus.COMPLETE;
      }

      if(walkResult === CreatureWalkResult.ARRIVED){
        // Nothing stopped this step.
      }else if(
        this.waypointHindered &&
        (this.waitingForDoor = findOpeningDoorOnLine(this.owner.area, this.owner.position, stepGoal ?? this.target_position))
      ){
        // Walked into a door that is still swinging open: stand and wait.
        this.driveStallTime = 0;
        this.pauseWalkInPlace(this.owner);
      }else if(
        walkResult === CreatureWalkResult.SHUT ||
        (walkResult === CreatureWalkResult.BLOCKED && !chaseLive && this.owner.walkBumpCount >= MAX_WALK_BUMPS)
      ){
        this.stopMoving(this.owner);
        this.setComputedPath(undefined);
        return ActionStatus.COMPLETE;
      }else if(walkResult === CreatureWalkResult.BLOCKED){
        // null = keep walking; COMPLETE / FAILED (undefined) = terminal
        const blockedStatus = this.handleWalkmeshBlocked(
          this.owner,
          askedRange,
          useRangeTarget
        );
        if(blockedStatus !== null){
          return blockedStatus;
        }
        const stallStatus = this.checkDriveStall(this.owner, stepFromX, stepFromY, delta);
        if(stallStatus !== null){
          return stallStatus;
        }
      }else{
        this.driveStallTime = 0;
      }

      // tickCreatureWalk / walk tick may clear the this.owner path on hard block (6 fails) — sync leaves
      // computedPath undefined; skip timer until next frame replot.
      if(this.computedPath){
        if(this.computedPath.timer < 0){
          if(this.computedPath.realtime){
            this.setComputedPath(undefined);
          }
        }else{
          this.computedPath.timer -= 10*delta;
        }
      }

      return this.tickMoveTimeout(this.owner, delta) ? ActionStatus.COMPLETE : ActionStatus.IN_PROGRESS;
    }else{
      if(chaseLive){
        if(!isInUseRange(this.owner, this.target)){
          const liveDist = Utility.Distance2D(this.owner.position, this.target.position);
          if(liveDist > range){
            // Arrived at the planned spot but the live target is still out of
            // range: head for the target itself, as both games do. Planning
            // the open spot again would pick the spot just reached.
            this.repathToLiveTargetInPlace(true);
            if(this.computedPath?.points?.length){
              const next = this.computedPath.points[0];
              if(next){
                this.stepWalkUpdate(this.owner, next.vector, run, delta);
              }
              return ActionStatus.IN_PROGRESS;
            }
          }
        }
      }
      this.stopMoving(this.owner);
      this.setComputedPath(undefined);
      return ActionStatus.COMPLETE;
    }
  }

  /**
   * Go on to the spot the current plan leads to. The goal as ordered can be
   * taken by somebody, and no way leads right up to it.
   */
  private keepPlannedGoal(): void {
    const planned = this.pathFindInfo?.dest;
    if(planned) this.target_position.copy(planned);
  }

  /**
   * A walk to a waypoint ends where the waypoint comes within range, if the
   * walker can go straight there. One that has to go round something goes
   * right up to the waypoint, unless nobody can stand there. Somebody met on
   * the way doesn't change a straight walk into one that goes right up.
   */
  private chooseWaypointStop(owner: Creature, range: number, behindWall: boolean): void {
    const setsOff = !this.waypointStopChosen;
    if(!setsOff && !this.aimsAtRangeEdge) return;
    this.waypointStopChosen = true;
    this.aimsAtRangeEdge = false;
    const area = owner.area;
    if(!area) return;
    if(!behindWall && this.aimAtRangeEdge(owner, range)) return;
    this.goesUpToWaypoint = setsOff && isSafeWalkPoint(area, this.target_position, owner);
  }

  /**
   * A walk to a door or an object ends where it comes within reach, if the
   * walker can go straight there. Its use point is often too tight to stand
   * on, and an open spot nearby can be too far off to use it from.
   */
  private aimForUseRange(owner: Creature, range: number, behindWall: boolean): void {
    this.aimsAtRangeEdge = false;
    if(!behindWall && owner.area) this.aimAtRangeEdge(owner, range);
  }

  /**
   * Aim at the spot where the goal comes within range.
   * @returns false when no clear straight line leads there.
   */
  private aimAtRangeEdge(owner: Creature, range: number): boolean {
    const distance = Utility.Distance2D(owner.position, this.target_position);
    if(distance <= range) return false;
    // A little inside, so that the walk ends within range.
    _rangeEdge.lerpVectors(this.target_position, owner.position, Math.max(0, range - 2 * ON_WAYPOINT) / distance);
    if(!hasClearWalkLine(owner.area, owner.position, _rangeEdge, owner)) return false;
    this.aimsAtRangeEdge = isSafeWalkPoint(owner.area, _rangeEdge, owner);
    if(this.aimsAtRangeEdge) this.target_position.copy(_rangeEdge);
    return true;
  }

  /** The way is blocked: a plan round it leads to the goal itself. */
  private keepGoalPastBlock(owner: Creature): void {
    if(!this.aimsAtRangeEdge){
      this.keepPlannedGoal();
      return;
    }
    this.aimsAtRangeEdge = false;
    this.resolveGoal(owner, false);
    this.pathFindInfo?.dest.copy(this.target_position);
  }

  /** Move the goal to the closest spot that can be reached and stood on. */
  private resolveGoal(owner: Creature, chaseLive: boolean): void {
    if(this.reuseResolvedGoal(owner, chaseLive)) return;
    const area = owner.area;
    if(area && typeof area.isPointWalkable === 'function' && !area.isPointWalkable(this.target_position)){
      // A goal off the walkmesh plans to the closest point that can be
      // reached (the game's grid search returns its closest result).
      this.target_position.copy(area.getNearestWalkablePoint(this.target_position, 0.05));
    }else if(area && typeof area.getNearestWalkablePoint === 'function' && typeof area.isPointWalkable !== 'function'){
      this.target_position.copy(area.getNearestWalkablePoint(this.target_position, 0.05));
    }
    const reach = this.useRangeTarget && !isCreature(this.target) ? this.getParameter<number>(6) : undefined;
    snapCapsuleSafeDest(owner, this.target_position, reach || Infinity);
    if(!chaseLive) this.rememberResolvedGoal(owner);
  }

  /** Use where this creature's last move resolved the same raw goal, if recent. */
  private reuseResolvedGoal(owner: Creature, chaseLive: boolean): boolean {
    if(chaseLive) return false;
    const hit = resolvedGoals.get(owner);
    if(
      !hit ||
      hit.areaId !== owner.area?.id ||
      !(GameState.time - hit.time <= RESOLVED_GOAL_TTL_S) ||
      hit.raw.distanceToSquared(this.real_target_position) > 1e-8
    ) return false;
    this.target_position.copy(hit.dest);
    return true;
  }

  private rememberResolvedGoal(owner: Creature): void {
    const areaId = owner.area?.id;
    if(typeof areaId !== 'number') return;
    let entry = resolvedGoals.get(owner);
    if(!entry){
      entry = { raw: new Vector3(), dest: new Vector3(), areaId, time: 0 };
      resolvedGoals.set(owner, entry);
    }
    entry.raw.copy(this.real_target_position);
    entry.dest.copy(this.target_position);
    entry.areaId = areaId;
    entry.time = GameState.time;
  }

  /**
   * No path to the goal: in TSL, wait 2–4 s before anything else runs. A timed move
   * (ForceMove) is then placed on its goal as given and completes; any other
   * move fails.
   */
  private failPlan(owner: Creature): ActionStatus {
    this.stopMoving(owner);
    this.setComputedPath(undefined);
    if(GameState.GameKey === GameEngineType.TSL){
      const wait = new GameState.ActionFactory.ActionWait(undefined, this.groupId);
      wait.setParameter(0, ActionParameterType.FLOAT, PLAN_FAILED_WAIT_S + Math.random() * PLAN_FAILED_WAIT_JITTER_S);
      owner.actionQueue.addFront(wait);
    }
    if(!this.hasMoveTimeout()) return ActionStatus.FAILED;
    teleportObject(owner, this.getParameter<number>(0), this.getParameter<number>(1), this.getParameter<number>(2), {
      caller: 'ActionMoveToPoint.failPlan',
    });
    return ActionStatus.COMPLETE;
  }

  /** Going after somebody alive, not to a place. */
  private isChase(): boolean {
    return !!this.target && isCreature(this.target) && typeof this.target.isDead === 'function' && !this.target.isDead();
  }

  private hasMoveTimeout(): boolean {
    const moveTimeout = this.getParameter<number>(8);
    return typeof moveTimeout === 'number' && moveTimeout > 0;
  }

  /**
   * creature walk update step toward the next waypoint.
   */
  private stepWalkUpdate(
    owner: Creature,
    goal: Vector3,
    run: boolean,
    delta: number
  ): CreatureWalkResult {
    owner.walk = !run;
    owner.force = 0;

    let remaining = this.pathRemaining(owner);
    // Live chase: ease against distance-to-target−arrive so SQRT engages earlier
    if(
      this.target &&
      isCreature(this.target)
    ){
      const range = this.getParameter<number>(6) || 0.1;
      const liveGap = Math.max(
        0,
        Utility.Distance2D(owner.position, this.target.position) - range
      );
      remaining = Math.max(remaining, liveGap);
    }

    const shortPath = (this.computedPath?.points?.length ?? 0) <= 2;
    const dx = goal.x - owner.position.x;
    const dy = goal.y - owner.position.y;
    const lenSq = dx * dx + dy * dy;
    let allowWalkBack = false;
    owner.lastMoveRan = !!run;
    if(!run && shortPath && lenSq < 4.0 && lenSq > 1e-8){
      const len = Math.sqrt(lenSq);
      const gx = dx / len;
      const gy = dy / len;
      const fx = Math.cos(owner.rotation.z + Math.PI / 2);
      const fy = Math.sin(owner.rotation.z + Math.PI / 2);
      if(fx * gx + fy * gy < WALK_BACK_DOT){
        allowWalkBack = true;
        owner.moveDirOverride = { x: gx, y: gy };
        owner.setAnimationState(ModuleCreatureAnimState.WALKING_BACK);
      }
    }
    if(!allowWalkBack){
      owner.moveDirOverride = undefined;
      const atan = Math.atan2(-dy, -dx);
      owner.setFacing(atan + Math.PI / 2, false, TURN_SPEED_FAST);
      owner.setAnimationState(run ? ModuleCreatureAnimState.RUNNING : ModuleCreatureAnimState.WALKING);
    }

    return tickCreatureWalk(owner, goal, run, delta, {
      remainingDistance: remaining,
      allowWalkBack,
      useRangeTargetId: this.useRangeTarget ? this.pathFindInfo?.targetObjectId : undefined,
      givesUp: !this.isChase(),
    });
  }

  /**
   * Hold still while pathfinding resumes — clear walk cycle / speed without
   * failing the action or running full stopMoving recovery.
   */
  /**
   * Count the move's timeout down; true when it ran out, the walk stopped and
   * a jump to the target, or close to the destination, is queued ahead. The
   * move then counts as complete.
   */
  private tickMoveTimeout(owner: Creature, delta: number): boolean {
    const moveTimeout = this.getParameter<number>(8);
    if(typeof moveTimeout !== 'number' || moveTimeout <= 0) return false;
    const timeout = moveTimeout - delta;
    if(timeout > 0){
      this.setParameter(8, ActionParameterType.FLOAT, timeout);
      return false;
    }
    this.stopMoving(owner);
    if(isGameObject(this.target)){
      const jump = new GameState.ActionFactory.ActionJumpToObject(undefined, this.groupId);
      jump.setParameter(0, ActionParameterType.DWORD, this.target.id);
      jump.setParameter(1, ActionParameterType.INT, 1);
      owner.actionQueue.addFront(jump);
      return true;
    }
    const fallback_action = new GameState.ActionFactory.ActionJumpToPoint(undefined, this.groupId);
    fallback_action.setParameter(0, ActionParameterType.FLOAT, this.real_target_position.x);
    fallback_action.setParameter(1, ActionParameterType.FLOAT, this.real_target_position.y);
    fallback_action.setParameter(2, ActionParameterType.FLOAT, this.real_target_position.z);
    fallback_action.setParameter(3, ActionParameterType.DWORD, owner.area?.id ?? 0);
    fallback_action.setParameter(4, ActionParameterType.INT, 1);
    fallback_action.setParameter(5, ActionParameterType.FLOAT, 1.0);
    fallback_action.setParameter(6, ActionParameterType.FLOAT, 0);
    fallback_action.setParameter(7, ActionParameterType.FLOAT, 0);
    owner.actionQueue.addFront(fallback_action);
    return true;
  }

  /**
   * True when a step that was not reported blocked still made almost no
   * headway toward its waypoint: the drive slid along whatever stopped it (a
   * door swinging open across the path) instead of standing still.
   */
  private isStepStalled(
    owner: Creature,
    fromX: number,
    fromY: number,
    goal: Vector3 | undefined,
    run: boolean,
    delta: number
  ): boolean {
    if(!goal || !(delta > 0)) return false;
    const gx = goal.x - fromX;
    const gy = goal.y - fromY;
    const len = Math.hypot(gx, gy);
    if(len < 1e-4) return false;
    const base = (run ? owner.getRunSpeed?.() : owner.getWalkSpeed?.()) ?? (run ? 5.4 : 1.7);
    const factor = owner.walkSpeedFactor > 0 ? owner.walkSpeedFactor : 0.1;
    const expected = Math.min(len, base * factor * delta);
    if(expected < 1e-4) return false;
    const progress = ((owner.position.x - fromX) * gx + (owner.position.y - fromY) * gy) / len;
    return progress < expected * STEP_STALL_PROGRESS;
  }

  private pauseWalkInPlace(owner: Creature): void {
    owner.force = 0;
    owner.speed = 0;
    owner.walkSpeedFactor = 0;
    owner.moveDirOverride = undefined;
    owner.setAnimationState?.(ModuleCreatureAnimState.PAUSE);
  }

  private consumeArrivedPathPoint(owner: Creature, range: number): void {
    const point = this.computedPath?.points?.[0];
    if(!point) return;
    if(this.isPathPointReached(owner, Utility.Distance2D(owner.position, point.vector), range)){
      this.computedPath.pop();
      this.waypointHindered = false;
    }
  }

  /**
   * Whether the leading path point counts as reached at this distance. A
   * waypoint short of the destination is walked right onto, as in both games:
   * the leg after it was only found clear from there, and cutting the corner
   * can brush past somebody the route goes round. One the mover can't step
   * onto is reached within {@link WAYPOINT_ARRIVE}, but only if the leg after
   * it can be walked from where the mover stands:
   * a corner waypoint (the foot of a ramp, say) left early puts the mover on
   * the wrong side of the corner, where the next leg crosses a gap or runs
   * head-on into the corner's end.
   *
   * The last point is reached on it, or once the destination is within range:
   * it can stop short of the destination (a use point inside a placeable's
   * footprint), so being within range of the point alone is not enough.
   */
  private isPathPointReached(owner: Creature, pointDistance: number, range: number): boolean {
    const points = this.computedPath?.points;
    if(!points?.length) return false;
    if(points.length === 1){
      return pointDistance <= (this.aimsAtRangeEdge ? ON_WAYPOINT : WAYPOINT_ARRIVE_EXACT) ||
        Utility.Distance2D(owner.position, this.target_position) <= range;
    }
    if(pointDistance <= ON_WAYPOINT) return true;
    if(!this.waypointHindered || pointDistance > WAYPOINT_ARRIVE) return false;
    if(pointDistance <= WAYPOINT_ARRIVE_EXACT) return true;
    const after = points[1]?.vector;
    return !after || !owner.area || (
      isCreatureCapsuleClear(owner.area, owner.position, after, { owner }).clear &&
      isWalkmeshLegClear(owner.area, owner.position, after, owner)
    );
  }

  private syncBlockedComputedPath(owner: Creature): void {
    const ownerPath = owner.getComputedPath?.();
    if(ownerPath !== this.computedPath){
      this.computedPath = ownerPath;
    }
  }

  /**
   * Walkmesh / stale-hop recovery after drive BLOCKED.
   * Creature blocks are handled inside tickCreatureWalk (hex / fail count);
   * this recovers when the next path hop is not walk-line clear.
   *
   * @returns `null` to keep walking; `COMPLETE` / `FAILED` to stop the action.
   * (`FAILED` is `undefined` in ActionStatus — do not use undefined as continue.)
   */
  private handleWalkmeshBlocked(
    owner: Creature,
    range: number,
    useRangeTarget: boolean
  ): ActionStatus | null {
    this.syncBlockedComputedPath(owner);

    // Already in arrive / use range — complete even if path is poisoned.
    if(useRangeTarget && this.target && isGameObject(this.target)){
      if(
        isInUseRange(owner, this.target) ||
        Utility.Distance2D(owner.position, this.real_target_position) <= range
      ){
        this.stopMoving(owner, false);
        this.setComputedPath(undefined);
        return ActionStatus.COMPLETE;
      }
    }else if(Utility.Distance2D(owner.position, this.target_position) <= range){
      this.stopMoving(owner);
      this.setComputedPath(undefined);
      return ActionStatus.COMPLETE;
    }

    // tickCreatureWalk may have cleared the path (creature hex / 6 fails).
    if(!this.computedPath?.points?.length){
      return this.escapeWalkmeshJam(owner);
    }

    const area = owner.area;
    const next = this.computedPath.points[0]?.vector;
    if(!area || !next){
      return this.escapeWalkmeshJam(owner);
    }

    const blockingTimer = owner.blockingTimer | 0;
    if(!isWalkmeshHopBlocked(area, owner.position, next, owner, blockingTimer)){
      return null;
    }

    dropWalkmeshBlockedPathPrefix(
      area,
      owner.position,
      this.computedPath,
      owner,
      blockingTimer
    );

    const still = this.computedPath?.points?.[0]?.vector;
    if(
      !still ||
      isWalkmeshHopBlocked(area, owner.position, still, owner, blockingTimer)
    ){
      return this.escapeWalkmeshJam(owner);
    }
    return null;
  }

  /**
   * The walk can be blocked in place while the path calls the next hop clear:
   * a waypoint that hugs a wall corner closer than the mover's personal space
   * passes the path's line test but not the walk step. Nothing else would end
   * that, so after {@link DRIVE_STALL_S} without progress take a walk-clear
   * detour, and fail once {@link DRIVE_STALL_MAX_ESCAPES} detours have not
   * helped (or none is found).
   *
   * @returns `null` to keep walking; `FAILED` to stop the action.
   */
  private checkDriveStall(owner: Creature, fromX: number, fromY: number, delta: number): ActionStatus | null {
    const moved = Math.hypot(owner.position.x - fromX, owner.position.y - fromY);
    if(moved > DRIVE_STALL_MOVED){
      this.driveStallTime = 0;
      return null;
    }
    this.driveStallTime += delta;
    if(this.driveStallTime < DRIVE_STALL_S) return null;
    this.driveStallTime = 0;
    if(this.driveStallEscapes < DRIVE_STALL_MAX_ESCAPES && this.tryWalkClearDetour(owner)){
      this.driveStallEscapes++;
      owner.blockingTimer = 0;
      return null;
    }
    this.stopMoving(owner);
    this.setComputedPath(undefined);
    return ActionStatus.FAILED;
  }

  /**
   * Repath from current position; if the first hop is still walkmesh-blocked
   * (or plot fails), ring-search a walk-clear detour. No escape → FAILED.
   * Throttled to at most once per {@link JAM_REPATH_COOLDOWN_S} so a stuck
   * creature does not spend a full path plan every tick.
   *
   * @returns `null` if a usable path was installed (or cooldown holds);
   *          otherwise `FAILED`.
   */
  private escapeWalkmeshJam(owner: Creature): ActionStatus | null {
    if(this.jamRepathCooldown > 0){
      // Keep blocked state; try again after cooldown.
      return null;
    }
    this.jamRepathCooldown = JAM_REPATH_COOLDOWN_S;

    this.keepGoalPastBlock(owner);
    this.repathFromCurrentPosition();

    const area = owner.area;
    const next = this.computedPath?.points?.[0]?.vector;
    const blockingTimer = owner.blockingTimer | 0;
    if(
      next &&
      area &&
      !isWalkmeshHopBlocked(area, owner.position, next, owner, blockingTimer)
    ){
      return null;
    }

    if(this.tryWalkClearDetour(owner)){
      return null;
    }

    this.stopMoving(owner);
    this.setComputedPath(undefined);
    return ActionStatus.FAILED;
  }

  /**
   * Ring-search a walk-clear intermediate and install a validated two-leg path
   * owner → detour → real destination. Does not mutate action destination params.
   * Off-walkmesh origins get a synthetic escape hop onto the detour.
   */
  private tryWalkClearDetour(owner: Creature): boolean {
    const area = owner.area;
    if(!area) return false;

    this.keepGoalPastBlock(owner);
    const realDest = this.target_position.clone();
    const detour = findWalkClearDetour(
      area,
      owner.position,
      realDest,
      owner
    );
    if(!detour) return false;

    const originOffMesh =
      typeof area.isPointWalkable === "function" &&
      !area.isPointWalkable(owner.position);

    let leg1Path: ComputedPath | undefined;
    if(originOffMesh){
      // Drive soft-start can leave the mesh; force the first waypoint onto the
      // rebased walkable / ring detour so buildWalkPath hop-clear does not kill recovery.
      leg1Path = ComputedPath.FromVector3List([detour.clone()]);
    }else{
      const leg1Info: PathFindInfoLite = {
        ownerId: owner.id,
        origin: owner.position.clone(),
        dest: detour.clone(),
        replot: true,
      };
      const leg1 = buildWalkPath(area, owner, leg1Info);
      if(leg1.code !== WalkPathCode.Ready || !leg1.path?.points?.length){
        return false;
      }
      leg1Path = leg1.path;
    }

    const leg2Info: PathFindInfoLite = {
      ownerId: owner.id,
      origin: detour.clone(),
      dest: realDest.clone(),
      replot: true,
    };
    const leg2 = buildWalkPath(area, owner, leg2Info);
    let leg2Path: ComputedPath | undefined =
      leg2.code === WalkPathCode.Ready && leg2.path?.points?.length
        ? leg2.path
        : undefined;
    if(!leg2Path){
      // Graph plot can Fail with NonWalk chords even when the straight
      // detour → dest chord is face-walkable — prefer the direct hop.
      if(
        Utility.Distance2D(detour, realDest) > 0.5 &&
        isWalkmeshEdgeWalkClear(area, detour, realDest, owner)
      ){
        leg2Path = ComputedPath.FromVector3List([realDest.clone()]);
      }else if(Utility.Distance2D(detour, realDest) > 0.5){
        // Detour may itself be the destination (nearest walkable clear to dest).
        return false;
      }
    }

    const merged = typeof leg1Path.clone === "function"
      ? leg1Path.clone()
      : leg1Path;
    if(leg2Path?.points?.length){
      if(typeof merged.merge === "function"){
        merged.merge(leg2Path);
      }else{
        return false;
      }
    }

    // Drop leading origin duplicates so the first hop is the detour.
    while(merged.points.length > 1){
      const first = merged.points[0]?.vector;
      if(!first) break;
      if(Utility.Distance2D(owner.position, first) > 0.05) break;
      merged.pop();
    }

    if(!merged.points?.length){
      return false;
    }

    // Narrow-corridor escape: validate and drive with personalSpace 0 so
    // doorway chords that are face-walkable are not rejected by appearance pad.
    owner.pathFindDrivePersonalSpace = 0;

    // Full hop-clear from an off-mesh start always fails; leg2 already validated
    // the on-mesh remainder when present.
    if(
      !originOffMesh &&
      !pathHopsAreWalkClear(area, owner.position, merged, owner)
    ){
      owner.pathFindDrivePersonalSpace = -1;
      return false;
    }

    // Keep pathFindInfo aimed at the real attack / move destination.
    if(!this.pathFindInfo){
      this.pathFindInfo = {
        ownerId: owner.id,
        origin: owner.position.clone(),
        dest: realDest.clone(),
      };
    }else{
      this.pathFindInfo.ownerId = owner.id;
      this.pathFindInfo.origin.copy(owner.position);
      this.pathFindInfo.dest.copy(realDest);
      this.pathFindInfo.replot = false;
      this.pathFindInfo.lastCode = WalkPathCode.Ready;
      this.pathFindInfo.lastOrigin = owner.position.clone();
      this.pathFindInfo.lastDest = realDest.clone();
    }

    const perspace = owner.pathFindApproachPersonalSpace > 0
      ? owner.pathFindApproachPersonalSpace
      : getPathPersonalSpace(owner);
    merged.fixWalkEdges?.(perspace);
    merged.setColor?.(owner.helperColor);
    this.setComputedPath(merged);
    setCreatureLocoState(owner, CreatureLocoState.PathWalk);
    if(originOffMesh){
      return true;
    }
    return !isWalkmeshHopBlocked(
      area,
      owner.position,
      merged.points[0].vector,
      owner,
      owner.blockingTimer | 0
    );
  }

  /**
   * Clear poisoned path and replot from the creature's current position.
   */
  private repathFromCurrentPosition(): void {
    if(!isCreature(this.owner)) return;
    setCreatureLocoState(this.owner, CreatureLocoState.Repath);
    this.setComputedPath(undefined);
    if(this.pathFindInfo){
      this.pathFindInfo.replot = true;
      this.pathFindInfo.origin.copy(this.owner.position);
      this.pathFindInfo.dest.copy(this.target_position);
      this.pathFindInfo.lastCode = undefined;
      this.pathFindInfo.lastOrigin = undefined;
      this.pathFindInfo.lastDest = undefined;
    }
    this.calculatePath();
    if(this.computedPath?.points?.length){
      setCreatureLocoState(this.owner, CreatureLocoState.PathWalk);
    }
  }

  private pathRemaining(owner: Creature): number {
    const pts = this.computedPath?.points;
    if(!pts?.length) return 0;
    let remaining = Utility.Distance2D(owner.position, pts[0].vector);
    for(let i = 1; i < pts.length; i++){
      remaining += Utility.Distance2D(pts[i - 1].vector, pts[i].vector);
    }
    return remaining;
  }

  /**
   * @param recoverStand Move the creature off an unsafe stand (see
   * ensureSafeStandingPosition). A mover that stopped because it reached
   * the object it is going to use stays put: standing close to that object is
   * the point, and moving it off can carry it back out of use range (TSL
   * 002EBO: T3-M4 at the lift, which then walked to it again forever).
   */
  private stopMoving(owner: Creature, recoverStand = true){
    // Clear physics + walk/run anim.
    owner.clearLocomotionState(false);
    // Drop narrow-corridor escape override.
    owner.pathFindDrivePersonalSpace = -1;
    // Mark locomotion paused at end of path.
    setCreatureLocoState(owner, CreatureLocoState.Paused);
    // PreferWalkable path ends can leave feet on a walk face inside the
    // wall buffer — recover so WASD can leave the stand.
    if(!recoverStand) return;
    if(this.cameRoundWall){
      // Do not step back behind the wall.
      ensureSafeStandingPosition(owner, (point) => this.hasClearLineToGoal(owner, point));
    }else{
      ensureSafeStandingPosition(owner);
    }
  }

  shouldRepathToMovingTarget(distanceToLive: number): boolean {
    if(!this.target || !isCreature(this.target)){
      return false;
    }
    const plannedFrom = this.liveChasePlannedFrom ?? this.target_position;
    const storedToLive = Utility.Distance2D(plannedFrom, this.real_target_position);
    if(storedToLive < 0.001) return false;
    const threshold = Math.max(2.0, distanceToLive * 0.4);
    return storedToLive > threshold;
  }

  /**
   * Keep combat state alive during continuous live chase so the 8s timer
   * does not clear attacks / remove actions mid-approach.
   */
  private refreshCombatStateDuringChase(owner: GameObject): void {
    if(!isCreature(owner)){
      return;
    }
    if(!owner.combatData?.combatState){
      return;
    }
    const chase = this.target;
    if(!chase || (isCreature(chase) && chase.isDead())){
      return;
    }
    const data = owner.combatData;
    const roundActionTarget = owner.combatRound?.action?.target;
    const isCombatChase =
      data.lastAttackTarget === chase ||
      data.lastAttemptedAttackTarget === chase ||
      data.lastSpellTarget === chase ||
      data.lastAttemptedSpellTarget === chase ||
      roundActionTarget === chase ||
      owner.combatRound?.attackTarget === chase ||
      owner.combatRound?.newAttackTarget === chase;
    if(!isCombatChase){
      return;
    }
    // Refresh combat-state timer only — do not re-run full engaged setup each tick.
    if(typeof owner.setCombatState === 'function'){
      owner.setCombatState(true);
    }else{
      owner.combatStateTimer = 8000;
    }
  }

  /**
   * How close to the live target the walker has to stand: the move's own
   * range or the use range, whichever is larger.
   */
  liveChaseReach(): number {
    const range = this.getParameter<number>(6) || 0.1;
    if(!isCreature(this.owner) || !this.target || !isGameObject(this.target)){
      return range;
    }
    const use = getUseRange(this.owner, this.target);
    return Math.max(range, use.ok ? use.range : 0);
  }

  /**
   * Update dest + replot on the same action — preserves walkSpeedFactor.
   * Used instead of COMPLETE → enqueueMoveToLiveTarget for ordinary chase drift.
   */
  repathToLiveTargetInPlace(direct: boolean = false){
    if(!this.target || !isCreature(this.owner) || !this.owner.area) return;

    const dest = direct
      ? this.real_target_position.clone()
      : snapLiveChaseDest(this.owner, this.real_target_position, this.liveChaseReach());
    if(!this.liveChasePlannedFrom) this.liveChasePlannedFrom = new Vector3();
    this.liveChasePlannedFrom.copy(this.real_target_position);

    this.target_position.copy(dest);
    this.setParameter(0, ActionParameterType.FLOAT, dest.x);
    this.setParameter(1, ActionParameterType.FLOAT, dest.y);
    this.setParameter(2, ActionParameterType.FLOAT, dest.z);
    // Creature-target drift past threshold → mark for repath.
    setCreatureLocoState(this.owner, CreatureLocoState.Repath);
    // Clear path only — do not stopMoving / clearLocomotionState
    this.setComputedPath(undefined);
    if(this.pathFindInfo){
      this.pathFindInfo.dest.copy(dest);
      this.pathFindInfo.origin.copy(this.owner.position);
    }
    this.calculatePath();
    // After replot, resume ordinary path walk
    if(this.computedPath?.points?.length){
      setCreatureLocoState(this.owner, CreatureLocoState.PathWalk);
    }
  }

  enqueueMoveToLiveTarget(range: number, moveFlags: number){
    if(!this.target || !isCreature(this.owner) || !this.owner.area) return;

    const dest = snapLiveChaseDest(this.owner, this.real_target_position, this.liveChaseReach());

    const timeout = this.getParameter<number>(8);
    const move = new GameState.ActionFactory.ActionMoveToPoint(undefined, this.groupId);
    move.setParameter(0, ActionParameterType.FLOAT, dest.x);
    move.setParameter(1, ActionParameterType.FLOAT, dest.y);
    move.setParameter(2, ActionParameterType.FLOAT, dest.z);
    move.setParameter(3, ActionParameterType.DWORD, this.target.area?.id ?? this.owner.area.id);
    move.setParameter(4, ActionParameterType.DWORD, this.target.id);
    move.setParameter(5, ActionParameterType.INT, moveFlags);
    move.setParameter(6, ActionParameterType.FLOAT, range);
    move.setParameter(7, ActionParameterType.INT, this.getParameter<number>(7) || 0);
    move.setParameter(8, ActionParameterType.FLOAT, typeof timeout === 'number' ? timeout : 0);
    move.liveChasePlannedFrom = this.real_target_position.clone();
    this.owner.actionQueue.addFront(move);
  }

  /**
   * Both games plan a way round only from a spot the walker can safely stand
   * on: one too close to somebody or to a wall is first put on the nearest.
   */
  private takeSafeStart(owner: Creature): void {
    if(this.pathFindInfo?.lastCode === WalkPathCode.Incomplete) return;
    const area = owner.area;
    if(!area?.path?.points?.length || isSafeWalkPoint(area, owner.position, owner)) return;
    if(hasClearWalkLine(area, owner.position, this.target_position, owner)) return;
    moveToSafeSpotNear(owner, owner.position, SAFE_START_RADIUS);
  }

  /** The walker has somebody to attack and is nearly there. */
  private isCloseQuarters(owner: Creature): boolean {
    return !!owner.combatData?.lastAttemptedAttackTarget
      && owner.position.distanceTo(this.real_target_position) < CLOSE_QUARTERS;
  }

  calculatePath(){
    if(!isCreature(this.owner)) return;

    const area = this.owner?.area;
    const closeQuarters = this.isCloseQuarters(this.owner);
    if(!closeQuarters) this.takeSafeStart(this.owner);
    if(!this.pathFindInfo){
      this.pathFindInfo = {
        ownerId: this.owner.id,
        origin: this.owner.position.clone(),
        dest: this.target_position.clone(),
      };
    }else{
      this.pathFindInfo.ownerId = this.owner.id;
      this.pathFindInfo.origin.copy(this.owner.position);
      this.pathFindInfo.dest.copy(this.target_position);
    }
    this.pathFindInfo.closeQuarters = closeQuarters;

    // Coming round a wall, the walk has to go all the way.
    const allTheWay = this.cameRoundWall || this.isGoalBehindWall(this.owner);
    this.pathFindInfo.range = allTheWay ? 0 : this.getParameter<number>(6) || 0;

    const destAreaId = this.getRawNumberParameter(3);
    if(typeof destAreaId === 'number'){
      this.pathFindInfo.destAreaId = destAreaId;
    }
    const liveTargetId = this.getRawNumberParameter(4);
    if(typeof liveTargetId === 'number' && liveTargetId > 0){
      this.pathFindInfo.targetObjectId = liveTargetId;
    }else if(this.target?.id){
      this.pathFindInfo.targetObjectId = this.target.id;
    }

    // The "endpoints unchanged" early-out keeps the caller's current path, so it
    // is only valid while there is one (the walk tick clears it on a body-block).
    if(!this.computedPath?.points?.length){
      this.pathFindInfo.replot = true;
    }

    const result = buildWalkPath(area, this.owner, this.pathFindInfo);

    if(result.code === WalkPathCode.Fail){
      this.setComputedPath(undefined);
      return;
    }

    // Ready without path — early-out; keep existing computedPath
    if(result.code === WalkPathCode.Ready && !result.path){
      return;
    }

    const path = result.path;
    if(!path){
      this.setComputedPath(undefined);
      return;
    }

    // Empty Incomplete (budget / DFS stub): do not drive a stay-put hop.
    // Mid-smooth Incomplete often already has a full polyline — discarding it
    // forced traverse+smooth every loco frame (live tar_m02ac droid/woman spin).
    if(result.code === WalkPathCode.Incomplete && !path.points?.length){
      this.setComputedPath(undefined);
      return;
    }

    // Ready or driveable Incomplete (mid-smooth / mid-DFS): ship points without
    // pathHopsAreWalkClear — that plot-grade check was re-run every stuck frame.
    path.fixWalkEdges(
      this.owner.pathFindApproachPersonalSpace > 0
        ? this.owner.pathFindApproachPersonalSpace
        : getPathPersonalSpace(this.owner)
    );
    path.setColor(this.owner.helperColor);
    this.setComputedPath(path);
    setCreatureLocoState(this.owner, CreatureLocoState.PathWalk);

    // Face-clear plot hops can still fail appearance personal-space in narrow
    // corridors (doorways) — allow drive to match the plot face-clear bar.
    const first = path.points[0]?.vector;
    if(
      first &&
      isWalkmeshHopBlocked(area, this.owner.position, first, this.owner, 0)
    ){
      this.owner.pathFindDrivePersonalSpace = 0;
    }
  }

  private getRawNumberParameter(index: number): number | undefined {
    const value = this.parameters[index]?.value;
    return typeof value === 'number' ? value : undefined;
  }

}
