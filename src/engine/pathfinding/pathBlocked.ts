import type { Creature } from "@engine/module/creature/Creature";
import { ensureMovementState } from "@engine/movement/creatureMovementState";
import { buildPathAroundCreature } from "@engine/pathfinding/pathAroundCreature";
import { GameState } from "@engine/runtime/GameState";

/**
 * What a walker does about somebody in its way: tell its scripts, then look for
 * a way round.
 *
 * @file pathBlocked.ts
 */

const PATH_BLOCKED_SCRIPT = 'k_def_pathfail01';
/** Standing below this makes a creature an enemy. */
const NOT_ENEMY_FROM = 11;
/** The script stops hearing of a walk that keeps running into people. */
const MAX_REPORTED_BUMPS = 6;
/** Somebody who has moved less than this still stands in the same place. */
const SAME_PLACE = 1e-3;

export type WayRound = {
  /** The path now leads round. */
  spliced: boolean;
  /** The script gave the walker something else to do. */
  newOrders: boolean;
  /** The walk ends here. Only for a walk that gives up. */
  shut: boolean;
};

export function isPathEnemy(other: Creature, walker: Creature): boolean {
  return (other.getReputation?.(walker) ?? 100) < NOT_ENEMY_FROM;
}

/** Run the script for a blocked way. Without an enemy there is just no way round. */
export function runPathBlockedScript(walker: Creature, blocker: Creature, enemy?: Creature): void {
  const state = ensureMovementState(walker);
  const contact = state.blockingObject;
  state.blockingObject = blocker;
  walker.foundEnemyCreature = enemy;
  GameState.NWScript?.Run(PATH_BLOCKED_SCRIPT, walker);
  if(state.blockingObject === blocker) state.blockingObject = contact;
}

/** The walker met this one before, and it still stands in the same place. */
function isStillInTheWay(walker: Creature, blocker: Creature): boolean {
  const last = walker.reportedInTheWay;
  const { x, y } = blocker.position;
  return !!last && last.id === blocker.id && Math.hypot(last.x - x, last.y - y) < SAME_PLACE;
}

/** The script hears of somebody once for each place it finds them in. */
function isNewInTheWay(walker: Creature, blocker: Creature): boolean {
  if(isStillInTheWay(walker, blocker)) return false;
  const { x, y } = blocker.position;
  walker.reportedInTheWay = { id: blocker.id, x, y };
  return (walker.walkBumpCount | 0) < MAX_REPORTED_BUMPS;
}

/**
 * A step met somebody who doesn't make way: go round them. A walk that gives up
 * ends when no way leads round, or when it meets them in the same place again.
 */
export function goRoundCreature(walker: Creature, blocker: Creature, givesUp = false): WayRound {
  if(givesUp && isStillInTheWay(walker, blocker)) return { spliced: false, newOrders: false, shut: true };
  const order = walker.actionQueue?.[0];
  const hasNewOrders = () => walker.actionQueue?.[0] !== order;
  const report = isNewInTheWay(walker, blocker);

  if(report && isPathEnemy(blocker, walker)){
    runPathBlockedScript(walker, blocker, blocker);
    if(hasNewOrders()) return { spliced: false, newOrders: true, shut: false };
  }

  const way = buildPathAroundCreature(walker, blocker);
  if(report){
    const enemy = way.foundEnemyOnPath;
    if(way.spliced && enemy && isPathEnemy(enemy, walker)) runPathBlockedScript(walker, blocker, enemy);
    else if(way.bothWaysShut) runPathBlockedScript(walker, blocker);
  }
  const shut = givesUp && !way.spliced;
  if(shut) walker.reportedInTheWay = undefined;
  return { spliced: way.spliced, newOrders: hasNewOrders(), shut };
}
